import I18n from 'i18n'
import Snackbar from 'react-native-snackbar'
import { errorDetailsButton, showErrorAlert } from './errorAlert'
import { writePersistentLog } from './PersistentLog'

const showFailure = (text: string, error?: any) => {
  void writePersistentLog('WARN', 'Error shown to user (snackbar)', text, error || '')
  const details = errorDetailsButton(error)
  return Snackbar.show({
    text,
    duration: Snackbar.LENGTH_LONG,
    ...(details ? { action: { ...details, textColor: '#ffffff' } } : {}),
  })
}

export const showNetworkRequiredSnackbarMessage = () => showFailure(I18n.t('error_network_required_snackbar'))
export const showServerErrorSnackbarMessage = (error?: any) => showFailure(I18n.t('error_data_retrieval'), error)
export const showSaveFailedSnackbarMessage = (error?: any) => showFailure(I18n.t('error_unknown'), error)
export const showNetworkRequiredAlert = () => showErrorAlert(I18n.t('error_title'), I18n.t('error_network_required_alert'))
