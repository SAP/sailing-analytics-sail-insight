// Device-level preferences load before Redux starts and survive sign-out.
// No log content is queued while the saved preference is unknown. A failed read leaves both features off.
export type Option = 'localLogging' | 'errorDetails'
const defaults = { localLogging: false, errorDetails: false }
let settings = { ...defaults }
let ready: Promise<boolean> | undefined
const pending: Partial<Record<Option, Promise<void>>> = {}
const key = (option: Option) => '@sail-insight/diagnostics/' + option
const storage = () => require('@react-native-async-storage/async-storage').default

export const loadDiagnosticSettings = (): Promise<boolean> => {
  if (!ready) ready = Promise.resolve().then(async () => {
    const options: Option[] = ['localLogging', 'errorDetails']
    const results = await storage().multiGet(options.map(key))
    const loaded = { ...defaults }
    for (const [k, v] of results) {
      const option = options.find(o => key(o) === k)
      if (option) loaded[option] = v === 'true' || (option === 'localLogging' && v === null)
    }
    settings = loaded
    return true
  }).catch(() => {
    ready = undefined // Keep both features off and retry on the next visit.
    return false
  })
  return ready
}
export const diagnosticSettings = () => ({ ...settings })

// A previous settings screen may have unmounted before its writes settled.
export const readDiagnosticSettings = async () => {
  if (!await loadDiagnosticSettings()) return undefined
  await Promise.all(Object.values(pending))
  return diagnosticSettings()
}

export const setDiagnosticSetting = (option: Option, value: boolean): Promise<void> => {
  const update = (pending[option] || Promise.resolve()).then(async () => {
    if (!await loadDiagnosticSettings()) throw new Error('Diagnostic settings unavailable')
    // The UI awaits this before displaying the changed switch. Failure keeps the prior setting.
    await storage().setItem(key(option), String(value))
    settings[option] = value
  })
  pending[option] = update.catch(() => undefined)
  return update
}
