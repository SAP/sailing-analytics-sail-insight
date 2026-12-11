import React, { useEffect, useRef, useState } from 'react'
import { Alert, Platform } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'
import I18n from 'i18n'
import EditItemSwitch from 'components/EditItemSwitch'
import Text from 'components/Text'
import TextButtonComponent from 'components/TextButton'
import { diagnosticSettings, loadDiagnosticSettings, Option, setDiagnosticSetting } from 'helpers/diagnosticSettings'
import { readPersistentLogs } from 'helpers/PersistentLog'
import styles from 'containers/ExpertSettings/styles'

// Type-only: TextButton's class declaration (protected state) fails TS2786 at every use on main.
const TextButton = TextButtonComponent as unknown as React.ComponentType<any>

export default function LocalDiagnosticsSettings() {
  const [values, setValues] = useState(diagnosticSettings)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  // Each switch has its own in-flight guard: a quick tap on the other setting
  // must not be dropped while the first one is still being stored.
  const pending = useRef<Partial<Record<Option, boolean>>>({})
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    void loadDiagnosticSettings().then(() => {
      if (mounted.current) { setValues(diagnosticSettings()); setReady(true) }
    })
    return () => { mounted.current = false }
  }, [])
  const toggle = async (option: Option, value: boolean) => {
    if (!ready || pending.current[option]) return
    pending.current[option] = true
    try {
      await setDiagnosticSetting(option, value)
      if (mounted.current) setValues(diagnosticSettings())
    } catch (_) { Alert.alert(I18n.t('error_diagnostics_unavailable')) }
    finally { pending.current[option] = false }
  }
  const copying = useRef(false)
  const copy = async () => {
    if (copying.current) return
    copying.current = true
    setBusy(true)
    try {
      const content = await readPersistentLogs()
      if (content) Clipboard.setString(content)
      Alert.alert(I18n.t(content ? 'text_diagnostics_copied_to_clipboard' : 'error_diagnostics_empty'))
    } catch (_) { Alert.alert(I18n.t('error_copy_diagnostics')) }
    finally { copying.current = false; if (mounted.current) setBusy(false) }
  }
  return <>
    <EditItemSwitch testID="e2e-local-logging-switch" style={styles.item} titleStyle={{ color: 'white' }}
      title={I18n.t('text_local_logging')} switchValue={values.localLogging}
      onSwitchValueChange={v => toggle('localLogging', v)} />
    <EditItemSwitch testID="e2e-show-error-details-switch" style={styles.item} titleStyle={{ color: 'white' }}
      title={I18n.t('text_show_error_details')} switchValue={values.errorDetails}
      onSwitchValueChange={v => toggle('errorDetails', v)} />
    <TextButton testID="e2e-copy-local-diagnostics" style={styles.button} textStyle={styles.buttonText}
      onPress={copy} isLoading={busy}>{I18n.t('caption_copy_local_diagnostics')}</TextButton>
    <Text style={{ color: 'white' }}>{I18n.t(Platform.OS === 'ios'
      ? 'text_local_diagnostics_location_ios' : 'text_local_diagnostics_location_android')}</Text>
  </>
}
