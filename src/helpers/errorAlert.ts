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

// Keep the preview and clipboard scope the same in forms and native alerts.
export type ErrorLogView = { content: string, preview: string, note?: string }

export async function readAppLogView(): Promise<ErrorLogView> {
  try {
    const content = await readPersistentLogs()
    return content
      ? { content, preview: content.slice(-6000), note: I18n.t('app_logs_context') + '\n' + I18n.t('app_logs_preview') }
      : { content: '', preview: I18n.t('app_logs_empty') }
  } catch (_) {
    return { content: '', preview: I18n.t('app_logs_unavailable') }
  }
}

export function showCopyLogFailure() {
  Alert.alert(I18n.t('error_copy_diagnostics'), I18n.t('error_copy_diagnostics_retry'))
}

let reading = false
export async function showTechnicalErrorDetails(specific?: string) {
  if (!diagnosticSettings().errorDetails || reading) return
  reading = true
  try {
    const view: ErrorLogView = specific ? { content: specific, preview: specific } : await readAppLogView()
    if (!diagnosticSettings().errorDetails) return
    const copy = specific ? 'caption_copy_error_details' : 'caption_copy_full_logs'
    const message = view.note ? view.note + '\n\n' + view.preview : view.preview
    Alert.alert(I18n.t('caption_error_details'), message, [
      ...(view.content ? [{ text: I18n.t(copy), onPress: () => {
        try { require('@react-native-clipboard/clipboard').default.setString(view.content) }
        catch (_) { showCopyLogFailure() }
      } }] : []),
      { text: I18n.t('caption_ok') },
    ])
  } finally { reading = false }
}

export function errorDetailsButton(error?: unknown) {
  const snapshot = captureErrorDetails(error)
  if (snapshot === undefined) return undefined
  return {
    text: I18n.t('caption_error_details'),
    onPress: () => { void showTechnicalErrorDetails(snapshot || undefined) },
  }
}

export function showErrorAlert(title: string, message?: string, error?: unknown) {
  void writePersistentLog('WARN', 'Error shown to user (alert)', title, message || '', error || '')
  const details = errorDetailsButton(error)
  if (details) Alert.alert(title, message, [details, { text: I18n.t('caption_ok') }])
  else Alert.alert(title, message)
}
