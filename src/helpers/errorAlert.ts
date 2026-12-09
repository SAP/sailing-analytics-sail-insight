import { Alert } from 'react-native'
import I18n from 'i18n'
import { diagnosticSettings } from './diagnosticSettings'
import { sanitizeDiagnostic } from './diagnosticsRedaction'
import { readPersistentLogs, writePersistentLog } from './PersistentLog'

const format = (value: any): string => {
  const safe = sanitizeDiagnostic(value)
  return (typeof safe === 'string' ? safe : JSON.stringify(safe) || '').slice(0, 2000)
}

export function getErrorDetails(error: any): string | undefined {
  if (error == null || error === '') return undefined
  try {
    if (typeof error !== 'object') return format(error)
    const body = error.data == null ? '' : format(error.data)
    const message = error.message && error.message !== error.data ? format(error.message) : ''
    return [format(error.name || 'Error'), error.status != null && 'Status: ' + format(error.status),
      error.diagnosticRoute && format(error.requestMethod || 'GET') + ' ' + format(error.diagnosticRoute),
      message, body && 'Response: ' + body].filter(Boolean).join('\n')
  } catch (_) { return undefined }
}

let reading = false
export async function showTechnicalErrorDetails(error?: unknown) {
  if (!diagnosticSettings().errorDetails || reading) return
  reading = true
  try {
    const specific = getErrorDetails(error)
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

export const errorDetailsButton = (error?: unknown) => diagnosticSettings().errorDetails
  ? { text: I18n.t('caption_error_details'), onPress: () => { void showTechnicalErrorDetails(error) } } : undefined

export function showErrorAlert(title: string, message?: string, error?: unknown) {
  void writePersistentLog('WARN', 'Error shown to user (alert)', title, message || '', error || '')
  const details = errorDetailsButton(error)
  if (details) Alert.alert(title, message, [details, { text: I18n.t('caption_ok') }])
  else Alert.alert(title, message)
}
