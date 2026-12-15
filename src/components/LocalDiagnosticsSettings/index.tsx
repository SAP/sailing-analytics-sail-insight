import React, { useEffect, useRef, useState } from 'react'
import { Alert, Platform } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'
import I18n from 'i18n'
import EditItemSwitch from 'components/EditItemSwitch'
import Text from 'components/Text'
import TextButtonComponent from 'components/TextButton'
import { diagnosticSettings, Option, readDiagnosticSettings, setDiagnosticSetting } from 'helpers/diagnosticSettings'
import { readPersistentLogs } from 'helpers/PersistentLog'
import { showCopyLogFailure } from 'helpers/errorAlert'
import useCopyConfirmation from 'helpers/useCopyConfirmation'
import styles from 'containers/ExpertSettings/styles'

// Type-only: TextButton's class declaration (protected state) fails TS2786 at every use on main.
const TextButton = TextButtonComponent as unknown as React.ComponentType<any>

export default function LocalDiagnosticsSettings() {
  const [values, setValues] = useState<Record<Option, boolean>>()
  const [busy, setBusy] = useState(false)
  const { copied, reset, confirm } = useCopyConfirmation()
  // Each switch has its own in-flight guard: a quick tap on the other setting
  // must not be dropped while the first one is still being stored.
  const pending = useRef<Partial<Record<Option, boolean>>>({})
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    void readDiagnosticSettings().then(saved => {
      if (!mounted.current) return
      if (saved) setValues(saved)
      else Alert.alert(I18n.t('error_diagnostic_settings_unavailable'), I18n.t('error_diagnostic_settings_retry'))
    })
    return () => { mounted.current = false }
  }, [])
  const toggle = async (option: Option, value: boolean) => {
    if (!values || pending.current[option]) return
    pending.current[option] = true
    try {
      await setDiagnosticSetting(option, value)
      if (mounted.current) setValues(diagnosticSettings())
    } catch (_) { Alert.alert(I18n.t('error_diagnostic_settings_unavailable'), I18n.t('error_diagnostic_settings_retry')) }
    finally { pending.current[option] = false }
  }
  const copying = useRef(false)
  const copy = async () => {
    if (copying.current) return
    copying.current = true
    reset()
    setBusy(true)
    try {
      const content = await readPersistentLogs()
      if (!mounted.current) return
      if (!content) { Alert.alert(I18n.t('error_diagnostics_empty')); return }
      Clipboard.setString(content)
      confirm()
    } catch (_) { if (mounted.current) showCopyLogFailure() }
    finally { copying.current = false; if (mounted.current) setBusy(false) }
  }
  return <>
    {values && <>
      <EditItemSwitch testID="e2e-local-logging-switch" style={styles.item} titleStyle={{ color: 'white' }}
        title={I18n.t('text_local_logging')} switchValue={values.localLogging}
        onSwitchValueChange={v => toggle('localLogging', v)} />
      <EditItemSwitch testID="e2e-show-error-details-switch" style={styles.item} titleStyle={{ color: 'white' }}
        title={I18n.t('text_show_error_details')} switchValue={values.errorDetails}
        onSwitchValueChange={v => toggle('errorDetails', v)} />
    </>}
    <TextButton testID="e2e-copy-local-diagnostics" style={styles.button} textStyle={styles.buttonText}
      onPress={copy} isLoading={busy}>{copied ? '✓' : I18n.t('caption_copy_local_diagnostics')}</TextButton>
    <Text style={{ color: 'white' }}>{I18n.t('text_diagnostics_saved_on_device')}{Platform.OS === 'android' &&
      `\n${I18n.t('text_local_diagnostics_location_android')}`}</Text>
  </>
}
