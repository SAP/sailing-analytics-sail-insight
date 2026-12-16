import { diagnosticSettings, loadDiagnosticSettings } from './diagnosticSettings'
import { pruneExistingLogs, writePersistentLog } from './PersistentLog'

let installed = false
// The canonical settings read begins before the first App require. Capture a
// generic startup marker only if the stored preference resolves true. Never queue
// an error object or its contents while the saved preference is unknown.
export function logStartupError(error: unknown) {
  if (diagnosticSettings().localLogging) return writePersistentLog('ERROR', 'App startup failed', error)
  return loadDiagnosticSettings().then(() => writePersistentLog('ERROR', 'App startup failed'))
}

export function installGlobalErrorLogging() {
  void loadDiagnosticSettings()
  void pruneExistingLogs()
  const utils = (globalThis as any).ErrorUtils
  if (installed || !utils || typeof utils.getGlobalHandler !== 'function' ||
        typeof utils.setGlobalHandler !== 'function') return
  const previous = utils.getGlobalHandler()
  if (typeof previous !== 'function') return
  utils.setGlobalHandler((error: unknown, fatal?: boolean) => {
    try { void writePersistentLog('ERROR', fatal ? 'Uncaught fatal JS error' : 'Uncaught JS error', error) }
    finally { previous(error, fatal) }
  })
  installed = true
}
