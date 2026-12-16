import React from 'react'
import { Keyboard, TextStyle, View, ViewProps } from 'react-native'
import { connect } from 'react-redux'

import { changeGpsBulkSetting, changeAnalyticsSetting, updateServerUrlSetting } from 'actions/settings'
import { getAppVersionText, openPrivacyPolicy, openTerms } from 'helpers/user'
import I18n from 'i18n'
import { getBulkGpsSetting, getEnableAnalyticsSettings, getServerUrlSetting } from 'selectors/settings'
import { DEFAULT_SERVER_URL } from 'environment/init'
import { getDeviceId } from 'services/CheckInService'
import * as Screens from 'navigation/Screens'
import EditItemSwitch from 'components/EditItemSwitch'
import ScrollContentView from 'components/ScrollContentView'
import Text from 'components/Text'
import TextButtonComponent from 'components/TextButton'
import TextInput from 'components/TextInput'
import { button, container } from 'styles/commons'
import styles from './styles'

// The existing TextButton base class has a protected state declaration.
const TextButton = TextButtonComponent as unknown as React.ComponentType<ViewProps & {
  textStyle?: TextStyle
  onPress?: () => void
  children?: React.ReactNode
}>

class AppSettings extends React.Component<{
  navigation: { navigate: (screen: typeof Screens.ExpertSettings) => void },
  serverUrl?: string,
  updateServerUrlSetting: (value: string) => void,
  changeGpsBulkSetting: (value: boolean) => void,
  bulkGpsSetting: boolean,
  enableAnalytics: boolean,
  changeAnalyticsSetting: (value: boolean) => void,
}> {

  public state = {
    serverDraft: undefined as string | undefined,
  }

  public render() {
    const savedServer = this.props.serverUrl
    const server = this.state.serverDraft ?? (savedServer === DEFAULT_SERVER_URL ? '' : savedServer ?? '')

    return (
      <ScrollContentView>
        <View style={[container.main, styles.container]}>
          {this.renderDeviceId()}
          <View>
            <EditItemSwitch
              style={styles.item}
              titleStyle={styles.title}
              title={I18n.t('caption_setting_analytics')}
              switchValue={this.props.enableAnalytics}
              onSwitchValueChange={this.props.changeAnalyticsSetting}
            />
            <EditItemSwitch
              style={styles.item2}
              titleStyle={styles.title}
              title={I18n.t('caption_setting_bulk_gps')}
              switchValue={this.props.bulkGpsSetting}
              onSwitchValueChange={this.props.changeGpsBulkSetting}
            />
          </View>
          <View style={styles.item}>
            <Text style={styles.title}>{I18n.t('text_base_server').toUpperCase()}</Text>
            <TextInput
              testID="e2e-server-url"
              accessibilityLabel={I18n.t('text_base_server')}
              placeholder={DEFAULT_SERVER_URL}
              value={server}
              defaultValue=""
              onChangeText={serverDraft => this.setState({ serverDraft })}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="done"
              hideTopPlaceholder
              onBlurWithoutText
            />
            <TextButton
              testID="e2e-save-server-url"
              style={[button.actionFullWidth, styles.serverSave]}
              textStyle={button.actionText}
              onPress={this.saveServer}
            >
              {I18n.t('caption_save')}
            </TextButton>
          </View>
          <View style={styles.textContainer}>
            <TextButton
              style={[styles.button]}
              textStyle={styles.buttonContent}
              onPress={openTerms}
            >
              {I18n.t('title_eula').toUpperCase()}
            </TextButton>
            <TextButton
              style={[styles.button]}
              textStyle={styles.buttonContent}
              onPress={openPrivacyPolicy}
            >
              {I18n.t('title_privacy_policy')}
            </TextButton>
            <TextButton
              testID="e2e-expert-settings-trigger"
              style={styles.button}
              textStyle={styles.buttonContent}
              onPress={() => this.props.navigation.navigate(Screens.ExpertSettings)}
            >
              {I18n.t('title_expert_settings')}
            </TextButton>
          </View>
        </View>
        <Text style={styles.item}>{getAppVersionText()}</Text>
      </ScrollContentView>
    )
  }

  private saveServer = () => {
    const value = this.state.serverDraft ?? this.props.serverUrl ?? ''
    this.props.updateServerUrlSetting(value.trim() || DEFAULT_SERVER_URL)
    this.setState({ serverDraft: undefined })
    Keyboard.dismiss()
  }

  protected renderDeviceId = () => {
    return (
      <View style={styles.item}>
        <Text style={styles.title}>{I18n.t('text_device_id').toUpperCase()}</Text>
        <Text style={styles.text}>{getDeviceId()}</Text>
      </View>
    )
  }

}

const mapStateToProps = (state: any) => ({
  bulkGpsSetting: getBulkGpsSetting(state),
  enableAnalytics: getEnableAnalyticsSettings(state),
  serverUrl: getServerUrlSetting(state),
})

export default connect(
  mapStateToProps, { changeGpsBulkSetting, changeAnalyticsSetting, updateServerUrlSetting })(
  AppSettings)
