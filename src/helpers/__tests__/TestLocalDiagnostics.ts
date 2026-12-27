jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true, default: { multiGet: jest.fn(), setItem: jest.fn() },
}))
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/docs', ExternalDirectoryPath: '/files', mkdir: jest.fn(),
  readDir: jest.fn(), exists: jest.fn(), appendFile: jest.fn(), unlink: jest.fn(), read: jest.fn(), readFile: jest.fn(),
}))
import AsyncStorage from '@react-native-async-storage/async-storage'
import RNFS from 'react-native-fs'
import { diagnosticSettings, setDiagnosticSetting, loadDiagnosticSettings } from '../diagnosticSettings'
import { diagnosticUrl, serializeDiagnostic } from '../diagnosticsRedaction'
import { writePersistentLog, readPersistentLogs, pruneExistingLogs, persistentLogDirectory } from '../PersistentLog'
import { getErrorDetails } from '../errorAlert'
import { Buffer } from 'buffer'
const fs = RNFS as any
const memory = AsyncStorage as any
const files = new Map<string, Buffer>()
const dir = persistentLogDirectory()
const date = new Date().toISOString().slice(0, 10)
const key = (n: string) => dir + '/' + n
const daily = 'sail-insight-' + date
beforeAll(() => {
  memory.multiGet.mockResolvedValue([])
  memory.setItem.mockResolvedValue(undefined)
  fs.exists.mockResolvedValue(true); fs.mkdir.mockResolvedValue(undefined)
  fs.readDir.mockImplementation(async () => Array.from(files, ([name, value]) => ({ name,
    path: key(name), isFile: () => true, size: value.length })))
  const name = (p: string) => p.slice(dir.length + 1)
  fs.unlink.mockImplementation(async (p: string) => { files.delete(name(p)) })
  fs.appendFile.mockImplementation(async (p: string, value: string) => {
    files.set(name(p), Buffer.concat([files.get(name(p)) || Buffer.alloc(0), Buffer.from(value)]))
  })
  // Like the iOS new architecture, which rejects RNFS.read's NSInteger * arguments.
  fs.read.mockRejectedValue(new Error('RNFSManager.read(): Objective C type NSInteger is unsupported.'))
  fs.readFile.mockImplementation(async (p: string, encoding: string) =>
    encoding === 'base64' && files.has(name(p)) ? files.get(name(p))!.toString('base64') : Promise.reject(new Error('ENOENT')))
})
beforeEach(async () => { files.clear(); await loadDiagnosticSettings(); await setDiagnosticSetting('localLogging', false) })
test('failed settings read keeps consent off, does not overwrite it and retries on reopening', async () => {
  let settings!: typeof import('../diagnosticSettings')
  jest.isolateModules(() => { settings = require('../diagnosticSettings') })
  memory.multiGet.mockRejectedValueOnce(new Error('storage'))
    .mockResolvedValueOnce([['@sail-insight/diagnostics/localLogging', 'true']])
  memory.setItem.mockClear()
  expect(await settings.readDiagnosticSettings()).toBeUndefined()
  expect(settings.diagnosticSettings()).toEqual({ localLogging: false, errorDetails: false })
  expect(await settings.readDiagnosticSettings()).toEqual({ localLogging: true, errorDetails: false })
  expect(memory.setItem).not.toHaveBeenCalled()
})

test('persist only when opted in, independently of technical details; never copy queued developer output', async () => {
  await setDiagnosticSetting('errorDetails', true)
  await writePersistentLog('WARN', 'before activation')
  expect(files.size).toBe(0)
  await setDiagnosticSetting('localLogging', true)
  await writePersistentLog('INFO', 'HTTP 401', { password: 'MY-PASSWORD', username: 'PERSON', eventId: 7 })
  await setDiagnosticSetting('localLogging', false)
  await writePersistentLog('WARN', 'after disabling')
  const actual = await readPersistentLogs()
  expect(actual).toContain('HTTP 401')
  expect(actual).toContain('"eventId":7')
  expect(actual).not.toMatch(/before activation|after disabling|MY-PASSWORD|PERSON/)
  expect(diagnosticSettings().errorDetails).toBe(true)
})
test('privacy boundary masks credentials, request parameters, path ids and nested data; useful labels survive', () => {
  const secret = 'never_export_QW3RTY'
  const url = 'https://me:password@server.test/security/api/restsecurity/access_token?password=' + secret
  expect(diagnosticUrl(url)).toBe('https://server.test/security/api/restsecurity/access_token')
  expect(diagnosticUrl('https://server.test/users/'+secret+'?random='+secret)).not.toContain(secret)
  for (const value of [
    {password: secret, deviceId: secret, 'set-cookie': secret, user_id: secret, data: [{email: secret}]},
    'Cookie: abc=1; sid='+secret, 'Authorization: Basic '+secret, 'Access-Token: '+secret,
    'token='+secret, '{"deviceId":"'+secret+'"}', url,
  ]) expect(serializeDiagnostic(value)).not.toContain(secret)
  const error = Object.assign(new Error('Failure'), {status: 409, data: {errorCodeName:'CONFLICT', token:secret}, diagnosticRoute:diagnosticUrl(url), requestMethod:'POST'})
  const detail = getErrorDetails(error)
  expect(detail).toContain('Status: 409'); expect(detail).toContain('POST https://'); expect(detail).toContain('CONFLICT')
  expect(detail).not.toContain(secret); expect(serializeDiagnostic(error)).not.toContain('CONFLICT')
})
test('caught HTTP errors keep the request metadata without persisting the response', () => {
  const error = Object.assign(new Error('response text'), {
    status: 409, data: 'response text', requestMethod: 'POST',
    diagnosticRoute: 'https://server.test/api/v1/createEvent',
  })
  expect(JSON.parse(serializeDiagnostic(error))).toEqual({
    name: 'Error', status: 409, method: 'POST', route: 'https://server.test/api/v1/createEvent',
  })
})
test('rolling and retention remove only expired/closed owned logs, without ever deleting active file or exceeding 25 MiB', async () => {
  for (let i=0;i<12;i++) files.set(daily+'-'+String(i+1).padStart(6,'0')+'.log', Buffer.alloc(2*1024*1024))
  files.set(daily+'-000013.log', Buffer.alloc(1024*1024))
  files.set('gps.db',Buffer.from('untouched'))
  files.set('sail-insight-2000-01-01.log',Buffer.alloc(64))
  await setDiagnosticSetting('localLogging', true)
  await writePersistentLog('ERROR','active remains')
  expect(files.has('gps.db')).toBe(true); expect(files.has('sail-insight-2000-01-01.log')).toBe(false)
  expect(files.get(daily+'-000013.log')!.subarray(-20).toString()).toContain('active remains')
  expect(Array.from(files).filter(([k])=>k.endsWith('.log')).reduce((n,[k,v])=>n+v.length,0)).toBeLessThanOrEqual(25*1024*1024)
  expect(Buffer.byteLength(await readPersistentLogs())).toBeLessThanOrEqual(256*1024)
})
test('failed cleanup cannot allow an extra append over the storage budget', async () => {
  files.set(daily+'.log', Buffer.alloc(25*1024*1024))
  fs.unlink.mockRejectedValueOnce(new Error('busy'))
  await setDiagnosticSetting('localLogging',true); await writePersistentLog('WARN','not enough disk')
  expect(files.size).toBe(1)
})
test('unknown log size aborts Copy before pruning any files', async () => {
  const name = daily + '.log'
  fs.readDir.mockResolvedValueOnce([{ name, path: key(name), isFile: () => true, size: undefined }])
  fs.unlink.mockClear()
  await expect(readPersistentLogs()).rejects.toThrow('Diagnostic log size unavailable')
  expect(fs.unlink).not.toHaveBeenCalled()
})

test('missing file reader fails Copy rather than exporting a placeholder', async () => {
  files.set(daily + '.log', Buffer.from('real entry'))
  const original = fs.readFile
  try {
    fs.readFile = undefined
    await expect(readPersistentLogs()).rejects.toThrow()
  } finally { fs.readFile = original }
  expect(await readPersistentLogs()).toBe('real entry')
})

test('logging and Copy recover after the log directory is removed while the app is open', async () => {
  await setDiagnosticSetting('localLogging', true)
  await writePersistentLog('INFO', 'before removal')
  expect(await readPersistentLogs()).toContain('before removal')
  files.clear()
  const readDirectory = fs.readDir.getMockImplementation()
  const makeDirectory = fs.mkdir.getMockImplementation()
  let removed = true
  fs.readDir.mockImplementation((p: string) => removed
    ? Promise.reject(new Error('Folder does not exist'))
    : readDirectory(p))
  fs.mkdir.mockImplementation((...args: any[]) => {
    removed = false
    return makeDirectory?.(...args)
  })
  try {
    await expect(readPersistentLogs()).rejects.toThrow('Folder does not exist')
    await writePersistentLog('INFO', 'after removal')
    expect(await readPersistentLogs()).toContain('after removal')
  } finally {
    fs.readDir.mockImplementation(readDirectory)
    fs.mkdir.mockImplementation(makeDirectory)
  }
})
test('no logs on first launch, expiry still happens with logging off', async () => {
  files.set('sail-insight-2000-01-01.log',Buffer.from('old')); files.set('gps.db',Buffer.from('unrelated'))
  await pruneExistingLogs()
  expect(Array.from(files.keys())).toEqual(['gps.db'])
})
test('bootstrap records only for opted-in installs and keeps the existing uncaught-error handler', async () => {
  const { installGlobalErrorLogging, logStartupError } = require('../globalErrorLogging')
  const oldUtils = (globalThis as any).ErrorUtils
  const previous = jest.fn()
  const utils = { getGlobalHandler: () => previous, setGlobalHandler: jest.fn() }
  try {
    ;(globalThis as any).ErrorUtils = utils
    installGlobalErrorLogging(); installGlobalErrorLogging()
    expect(utils.setGlobalHandler).toHaveBeenCalledTimes(1)
    await logStartupError(new Error('before opt-in'))
    expect(files.size).toBe(0)
    await setDiagnosticSetting('localLogging', true)
    const error = new Error('handler failure')
    utils.setGlobalHandler.mock.calls[0][0](error, true)
    expect(previous).toHaveBeenCalledWith(error, true)
    await logStartupError(new Error('module load failed'))
    const log = await readPersistentLogs()
    expect(log).toContain('Uncaught fatal JS error'); expect(log).toContain('module load failed')
    expect(log).not.toContain('before opt-in')
  } finally { (globalThis as any).ErrorUtils = oldUtils }
})
test('masks actual account and tracking-device aliases in structured, JSON and inline diagnostics', () => {
  const identities = {
    errorCodeName: 'DEVICE_ALREADY_BOUND',
    authorName: 'PRIVATE_PERSON_NAME',
    currentTrackingDeviceId: { id: 'PRIVATE_TRACK_ID', stringRepresentation: 'PRIVATE_REPR' },
    body: {
      author_name: 'PRIVATE_PERSON_NAME',
      device_identifier: ['PRIVATE_TRACK_ID'],
      stringRepresentation: 'PRIVATE_REPR',
    },
  }
  for (const response of [identities, JSON.stringify(identities)]) {
    const saved = serializeDiagnostic({ body: response })
    const details = getErrorDetails({ status: 409, data: response })
    expect(saved).toContain('DEVICE_ALREADY_BOUND')
    expect(details).toContain('DEVICE_ALREADY_BOUND')
    expect(saved).not.toContain('PRIVATE_')
    expect(details).not.toContain('PRIVATE_')
  }
  const inline = 'authorName: PRIVATE_PERSON_NAME no separate token required\n' +
    'currentTrackingDeviceId={ id: PRIVATE_TRACK_ID, stringRepresentation: PRIVATE_REPR }'
  expect(serializeDiagnostic(inline)).not.toContain('PRIVATE_')
})
test('Copy on a fresh install with logging never enabled creates no log folder', async () => {
  fs.exists.mockResolvedValueOnce(false)
  fs.mkdir.mockClear()
  let fresh: typeof import('../PersistentLog')
  jest.isolateModules(() => { fresh = require('../PersistentLog') })
  expect(await fresh!.readPersistentLogs()).toBe('')
  expect(fs.mkdir).not.toHaveBeenCalled()
})
