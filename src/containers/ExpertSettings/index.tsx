import Images from '@assets/Images'
import ScrollContentView from 'components/ScrollContentView'
import LocalDiagnosticsSettings from 'components/LocalDiagnosticsSettings'
import Text from 'components/Text'
import TextButton from 'components/TextButton'
import I18n from 'i18n'
import React from 'react'
import { Alert, Image, View } from 'react-native'
import BackgroundGeolocation from 'react-native-background-geolocation'
import { connect } from 'react-redux'

import { container, image, text } from 'styles/commons'
import { $extraSpacingScrollContent } from 'styles/dimensions'
import {
  updateVerboseLoggingSetting,
} from '../../actions/settings'
import EditItemSwitch from '../../components/EditItemSwitch'
import {
  getVerboseLoggingSetting,
} from '../../selectors/settings'
import styles from './styles'

interface Props {
  navigation: { goBack: () => void },
  verboseLogging: boolean,
  updateVerboseLoggingSetting: (value: boolean) => void,
}

class ExpertSettings extends React.Component<Props> {

  public state = {
    emailLoading: false,
  }

  public render() {
    return (
      <ScrollContentView extraHeight={$extraSpacingScrollContent}>
        <View style={container.stretchContent}>
          <Image style={image.headerMedium} source={Images.header.sailors}/>
          <View style={styles.textContainer}>
            <Text style={styles.claim}>{I18n.t('text_development_claim_01')}</Text>
            <Text style={[styles.claim, text.claimHighlighted]}>{I18n.t('text_development_claim_02')}</Text>
          </View>
        </View>
        <View style={container.largeHorizontalMargin}>
          <LocalDiagnosticsSettings />
          <EditItemSwitch
            style={styles.item}
            titleStyle={{ color: 'white' }}
            title={I18n.t('text_verbose_logging')}
            testID="e2e-verbose-logging-switch"
            switchValue={this.props.verboseLogging}
            onSwitchValueChange={this.props.updateVerboseLoggingSetting}
          />
        </View>
        <View style={[container.largeHorizontalMargin, styles.emailContainer]}>
          <TextButton
            style={styles.button}
            textStyle={styles.buttonText}
            onPress={this.onLogToEmailSubmit}
            isLoading={this.state.emailLoading}
          >
            {I18n.t('caption_send_log_to_email')}
          </TextButton>
        </View>
      </ScrollContentView >
    )
  }

  protected onLogToEmailSubmit = () => {
    this.setState({ emailLoading: true })
    BackgroundGeolocation.logger.emailLog('support@sapsailing.com').then(() => {
      Alert.alert(I18n.t('caption_success'))
      this.props.navigation.goBack()
    }).catch(() => {
      Alert.alert(I18n.t('error_unknown'))
    }).finally(() => {
      this.setState({ emailLoading: false })
    })
  }
}

const mapStateToProps = (state: any) => {
  return {
    verboseLogging: getVerboseLoggingSetting(state),
  };
}

export default connect(
  mapStateToProps,
  { updateVerboseLoggingSetting },
)(ExpertSettings)
