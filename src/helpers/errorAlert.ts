import { Alert } from 'react-native'
import I18n from 'i18n'
import { diagnosticSettings } from './diagnosticSettings'
import { sanitizeDiagnostic } from './diagnosticsRedaction'
import { readPersistentLogs, writePersistentLog } from './PersistentLog'

const format = (value: any, limit = 2000): string => {
  const safe = sanitizeDiagnostic(value)
  return (typeof safe === 'string' ? safe : JSON.stringify(safe) || '').slice(0, limit)
}

export function getErrorDetails(error: any): string | undefined {
  if (error == null || error === '') return undefined
  try {
    if (typeof error !== 'object') return format(error)
    const body = error.data == null ? '' : format(error.data)
    const message = error.message && error.message !== error.data ? format(error.message, 1500) : ''
    return [format(error.name || 'Error', 100), error.status != null && 'Status: ' + format(error.status, 20),
      error.diagnosticRoute && format(error.requestMethod || 'GET', 15) + ' ' + format(error.diagnosticRoute, 400),
      message, body && 'Response: ' + body].filter(Boolean).join('\n')
  } catch (_) { return undefined }
}

// Undefined means no enabled, active error; null requests the recent-log fallback.
export function captureErrorDetails(error?: unknown): string | null | undefined {
  return diagnosticSettings().errorDetails ? getErrorDetails(error) || null : undefined
}

let reading = false
export async function showTechnicalErrorDetails(specific?: string) {
  if (!diagnosticSettings().errorDetails || reading) return
  reading = true
  try {
    const recent = specific ? '' : await readPersistentLogs()
    const content = specific || (recent ? I18n.t('error_recent_diagnostics_notice') + '\n\n' + recent : '')
    Alert.alert(I18n.t('caption_error_details'), content ? (specific || I18n.t('error_recent_diagnostics_notice') + '\n\n' + recent.slice(-6000)) : I18n.t('error_diagnostics_empty'), [
      ...(content ? [{ text: I18n.t('caption_copy_error_details'), onPress: () => {
        try { require('@react-native-clipboard/clipboard').default.setString(content) } catch (_) { Alert.alert(I18n.t('error_copy_diagnostics')) }
      } }] : []),
      { text: I18n.t('caption_ok') },
    ])
  } catch (_) { Alert.alert(I18n.t('error_diagnostics_unavailable')) }
  finally { reading = false }
}

export function errorDetailsButton(error?: unknown) {
  const snapshot = captureErrorDetails(error)
  if (snapshot === undefined) return undefined
  return { text: I18n.t('caption_error_details'), onPress: () => { void showTechnicalErrorDetails(snapshot || undefined) } }
}

export function showErrorAlert(title: string, message?: string, error?: unknown) {
  void writePersistentLog('WARN', 'Error shown to user (alert)', title, message || '', error || '')
  const details = errorDetailsButton(error)
  if (details) Alert.alert(title, message, [details, { text: I18n.t('caption_ok') }])
  else Alert.alert(title, message)
}
