jest.mock('api/authorization', () => ({ tokenSigner: jest.fn() }))
jest.mock('environment', () => ({ DEV_MODE: true, isPlatformAndroid: true }))
jest.mock('api/config', () => ({
  HttpMethods: { GET: 'GET' },
  getE2EBackendUrl: () => undefined, // Ordinary app mode, without a test backend.
}))
jest.mock('@react-native-firebase/crashlytics', () => () => ({ setAttribute: jest.fn(), recordError: jest.fn() }))
jest.mock('helpers/Logger', () => ({ __esModule: true, default: { groupedDebug: jest.fn() } }))
jest.mock('helpers/PersistentLog', () => ({ writePersistentLog: jest.fn() }))
import { request } from '../networking'
import Logger from 'helpers/Logger'
import { writePersistentLog } from 'helpers/PersistentLog'

const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch; jest.clearAllMocks() })
const respond = (status: number) => { globalThis.fetch = jest.fn().mockResolvedValue({
  ok: status < 300, status, clone: () => ({ json: async () => ({secret:'existing debug console only'}) }),
}) as any }
test('API status/duration and safe route go to local storage, existing debug group is still delivered', async () => {
  respond(401)
  const url = 'https://sailing.test/security/api/restsecurity/access_token?password=QUERY_SECRET'
  const headers = {authorization:'HEADER_SECRET'}
  const response = await request(url, {method:'POST', headers, body:{password:'BODY_SECRET'}})
  expect(response.status).toBe(401)
  expect(writePersistentLog).toHaveBeenCalledWith('WARN','API','POST',
    'https://sailing.test/security/api/restsecurity/access_token','HTTP 401',expect.stringMatching(/^\d+ms$/))
  expect(JSON.stringify((writePersistentLog as jest.Mock).mock.calls)).not.toMatch(/SECRET|existing debug/)
  expect(Logger.groupedDebug).toHaveBeenCalledTimes(1)
})
test('suppresses routine successful GPS uploads only; failures and individual mark fixes remain visible', async () => {
  const url='https://sailing.test/sailingserver/api/v1/gps_fixes'
  respond(200); await request(url); expect(writePersistentLog).not.toHaveBeenCalled()
  respond(500); await request(url); expect(writePersistentLog).toHaveBeenCalledTimes(1)
  respond(200); await request(url.replace('/gps_fixes','/marks/5/gps_fixes'));expect(writePersistentLog).toHaveBeenCalledTimes(2)
})
test('network failure is recorded and the original rejection still reaches the caller', async () => {
  const err = new Error('Network request failed')
  globalThis.fetch = jest.fn().mockRejectedValue(err) as any
  await expect(request('https://sailing.test/api/v1')).rejects.toBe(err)
  expect(writePersistentLog).toHaveBeenCalledWith('WARN','API','GET','https://sailing.test/api/v1','connection error',expect.any(String),err)
})
