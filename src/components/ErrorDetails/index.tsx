import React, { useState } from 'react'
import { Platform, StyleSheet, TouchableOpacity, View, Alert } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'

import { diagnosticSettings } from 'helpers/diagnosticSettings'
import { showTechnicalErrorDetails } from 'helpers/errorAlert'
import Text from 'components/Text'
import I18n from 'i18n'

/**
 * Collapsible technical error details for pro users, meant to sit under an
 * existing (red) error text. The details are selectable so they can be copied.
 */
const ErrorDetails = ({ details }: { details?: string | null }) => {
  const [expanded, setExpanded] = useState(false)
  if (!diagnosticSettings().errorDetails || details === undefined) {
    return null
  }
  return (
    <View style={styles.container}>
      <TouchableOpacity onPress={() => details ? setExpanded(!expanded) : void showTechnicalErrorDetails()}>
        <Text style={styles.toggle}>
          {I18n.t(expanded && details ? 'caption_hide_error_details' : 'caption_show_error_details')}
        </Text>
      </TouchableOpacity>
      {expanded && details && <>
        <Text selectable style={styles.details}>{details}</Text>
        <TouchableOpacity onPress={() => {
          try {
            Clipboard.setString(details)
            Alert.alert(I18n.t('text_diagnostics_copied_to_clipboard'))
          } catch (_) {
            Alert.alert(I18n.t('error_copy_diagnostics'))
          }
        }}>
          <Text style={styles.toggle}>{I18n.t('caption_copy_error_details')}</Text>
        </TouchableOpacity>
      </>}
    </View>
  )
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
