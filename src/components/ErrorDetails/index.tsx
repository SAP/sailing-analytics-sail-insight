import React, { useEffect, useState } from 'react'
import { Platform, StyleSheet, TouchableOpacity, View } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'

import { diagnosticSettings } from 'helpers/diagnosticSettings'
import { type ErrorLogView, readAppLogView, showCopyLogFailure } from 'helpers/errorAlert'
import useCopyConfirmation from 'helpers/useCopyConfirmation'
import Text from 'components/Text'
import I18n from 'i18n'

const ErrorDetailsPanel = ({ details }: { details: string | null }) => {
  const [expanded, setExpanded] = useState(false)
  const [fallback, setFallback] = useState<ErrorLogView>()
  const { copied, reset, confirm } = useCopyConfirmation()

  useEffect(() => {
    if (!expanded || details !== null) return
    let cancelled = false
    void readAppLogView().then(view => { if (!cancelled) setFallback(view) })
    return () => { cancelled = true }
  }, [expanded, details])

  const view: ErrorLogView | undefined = details === null ? fallback : { preview: details, content: details }
  const label = expanded ? 'caption_hide_error_details' : 'caption_show_error_details'
  const copyLabel = details === null ? 'caption_copy_full_logs' : 'caption_copy_error_details'
  const content = view?.content
  return (
    <View style={styles.container}>
      <TouchableOpacity testID="e2e-error-details-toggle" accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => {
          if (expanded) { reset(); setFallback(undefined) }
          setExpanded(!expanded)
        }}>
        <Text style={styles.toggle}>{I18n.t(label)}</Text>
      </TouchableOpacity>
      {expanded && view && <>
        {view.note && <Text style={styles.note}>{view.note}</Text>}
        <Text selectable style={styles.details}>{view.preview}</Text>
        {!!content && <TouchableOpacity testID="e2e-error-details-copy" accessibilityRole="button"
          accessibilityLabel={I18n.t(copied ? 'text_diagnostics_copied_to_clipboard' : copyLabel)}
          onPress={() => {
            reset()
            try { Clipboard.setString(content); confirm() }
            catch (_) { showCopyLogFailure() }
          }}>
          <Text style={styles.toggle}>{copied ? '✓' : I18n.t(copyLabel)}</Text>
        </TouchableOpacity>}
      </>}
    </View>
  )
}

const ErrorDetails = ({ details }: { details?: string | null }) => {
  if (!diagnosticSettings().errorDetails || details === undefined) return null
  return <ErrorDetailsPanel key={details === null ? 'fallback' : 'specific:' + details} details={details} />
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
    marginTop: 4,
  },
  toggle: {
    color: '#FFFFFF',
    fontSize: 13,
    textDecorationLine: 'underline',
    textAlign: 'center',
    paddingVertical: 4,
  },
  note: { color: '#FFFFFF', fontSize: 12, marginBottom: 4 },
  details: {
    color: '#FFFFFF',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 11,
    padding: 8,
    borderRadius: 4,
    textAlign: 'left',
  },
})

export default ErrorDetails
