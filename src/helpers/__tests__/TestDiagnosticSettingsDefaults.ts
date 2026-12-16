const mockValues = new Map<string, string>()
const mockMultiGet = jest.fn(async (keys: string[]) =>
  keys.map(key => [key, mockValues.get(key) ?? null]))

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    multiGet: (keys: string[]) => mockMultiGet(keys),
    setItem: async (key: string, value: string) => { mockValues.set(key, value) },
  },
}))

const restart = () => {
  let settings!: typeof import('../diagnosticSettings')
  jest.isolateModules(() => { settings = require('../diagnosticSettings') })
  return settings
}

beforeEach(() => {
  mockValues.clear()
  mockMultiGet.mockClear()
})

test('starts off until storage confirms no local logging preference, then enables only local logs', async () => {
  const settings = restart()
  const loading = settings.loadDiagnosticSettings()
  expect(settings.diagnosticSettings()).toEqual({ localLogging: false, errorDetails: false })
  await expect(loading).resolves.toBe(true)
  expect(settings.diagnosticSettings()).toEqual({ localLogging: true, errorDetails: false })
  expect(mockValues.size).toBe(0)
})

test('explicit off and existing error-details preference survive a restart', async () => {
  const settings = restart()
  await settings.setDiagnosticSetting('localLogging', false)
  await settings.setDiagnosticSetting('errorDetails', true)
  const next = restart()
  await expect(next.readDiagnosticSettings()).resolves.toEqual({ localLogging: false, errorDetails: true })
})

test('a failed read leaves logging off without writing a preference and can be retried', async () => {
  mockMultiGet.mockRejectedValueOnce(new Error('read'))
  const settings = restart()
  await expect(settings.loadDiagnosticSettings()).resolves.toBe(false)
  expect(settings.diagnosticSettings()).toEqual({ localLogging: false, errorDetails: false })
  expect(mockValues.size).toBe(0)
  await expect(settings.readDiagnosticSettings()).resolves.toEqual({ localLogging: true, errorDetails: false })
})
