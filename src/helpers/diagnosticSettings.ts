// Device-level consent applies before Redux starts and survives sign-out.
// No log content is queued while consent is unknown. A failed read leaves both features off.
export type Option = 'localLogging' | 'errorDetails'
const defaults = { localLogging: false, errorDetails: false }
let settings = { ...defaults }
let ready: Promise<void> | undefined
const pending: Partial<Record<Option, Promise<void>>> = {}
const key = (option: Option) => '@sail-insight/diagnostics/' + option
const storage = () => require('@react-native-async-storage/async-storage').default

export const loadDiagnosticSettings = (): Promise<void> => {
  if (!ready) ready = Promise.resolve().then(async () => {
    const options: Option[] = ['localLogging', 'errorDetails']
    const results = await storage().multiGet(options.map(key))
    for (const [k, v] of results) {
      const option = options.find(o => key(o) === k)
      if (option) settings[option] = v === 'true'
    }
  }).catch(() => undefined)
  return ready
}
export const diagnosticSettings = () => ({ ...settings })

export const setDiagnosticSetting = (option: Option, value: boolean): Promise<void> => {
  const update = (pending[option] || loadDiagnosticSettings()).then(async () => {
    // The UI awaits this before displaying the changed switch. Failure keeps the prior setting.
    await storage().setItem(key(option), String(value))
    settings[option] = value
  })
  pending[option] = update.catch(() => undefined)
  return update
}
