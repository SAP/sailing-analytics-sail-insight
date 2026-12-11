import ErrorDetails from 'components/ErrorDetails'
import { writePersistentLog } from 'helpers/PersistentLog'
import { captureErrorDetails, showErrorAlert } from 'helpers/errorAlert'
import { always, compose, concat, objOf, reduce, flatten, isEmpty,
  map, values, defaultTo, reject, isNil, when, equals, pick } from 'ramda'
import { Platform, Keyboard } from 'react-native'
import { getErrorDisplayMessage } from 'helpers/texts'
import { Component,  fold, nothing, fromClass, nothingAsClass,
  recomposeLifecycle as lifecycle,
  recomposeWithStateHandlers as withStateHandlers,
  recomposeWithState as withState,
  recomposeBranch as branch,
  reduxConnect as connect } from 'components/fp/component'
import { scrollView, text, view, keyboardAvoidingView, textButton } from 'components/fp/react-native'
import { reduxForm } from 'components/fp/redux-form'
import { getFormSyncErrors, hasSubmitFailed } from 'redux-form'
import BasicsSetup from 'containers/session/BasicsSetup'
import RacesAndScoring from 'containers/session/RacesAndScoring'
import TypeAndBoatClass from 'containers/session/TypeAndBoatClass'
import { createEventActionQueue, updateCreatingEvent } from 'actions/events'
import {
  EVENT_CREATION_FORM_NAME,
  eventCreationDataFromFormValues,
  FORM_KEY_DATE_TO,
  FORM_KEY_REGATTA_TYPE,
  FORM_KEY_NUMBER_OF_RACES,
  generateInitialValues,
  validate,
  generateDefaultValues,
} from 'forms/eventCreation'
import { getFormFieldValue } from 'selectors/form'
import I18n from 'i18n'
import { selfTrackingApi } from 'api'
import { BoatClassesBody } from '../../../api/endpoints/types'
import { $LightBlue } from 'styles/colors'
import styles from './styles'
import { $declineColor } from 'styles/colors'
import IconText from 'components/IconText'
import Images from '@assets/Images'
import { isCreatingEvent } from 'selectors/event'
import { isNetworkConnected } from 'selectors/network'
import { showNetworkRequiredSnackbarMessage } from 'helpers/network'

const icon = compose(
  fromClass(IconText).contramap,
  always)

const mapStateToProps = (state: any) => ({
  initialValues: generateInitialValues(),
  defaultValues: generateDefaultValues(),
  maxNumberOfDiscards: getFormFieldValue(EVENT_CREATION_FORM_NAME, FORM_KEY_NUMBER_OF_RACES)(state) + 1,
  regattaType: getFormFieldValue(EVENT_CREATION_FORM_NAME, FORM_KEY_REGATTA_TYPE)(state),
  endDate: getFormFieldValue(EVENT_CREATION_FORM_NAME, FORM_KEY_DATE_TO)(state),
  formErrors: compose(
    values,
    when(always(equals(hasSubmitFailed(EVENT_CREATION_FORM_NAME)(state), false)), always({})),
    defaultTo({}))(
    getFormSyncErrors(EVENT_CREATION_FORM_NAME)(state)),
  isCreatingEvent: isCreatingEvent(state),
  isNetworkConnected: isNetworkConnected(state),
})

const createEvent = (props: any) => async (formValues: any) => {
  const eventCreationData = eventCreationDataFromFormValues({...props.defaultValues, ...formValues})

  Keyboard.dismiss()
  props.setApiErrors([])
  props.setApiErrorDetails(undefined)

  if (!props.isNetworkConnected) {
    showNetworkRequiredSnackbarMessage()
    return
  }

  try {
    await props.createEventActionQueue({ eventData: eventCreationData, navigation: props.navigation }).execute()
  } catch (e) {
    const message = getErrorDisplayMessage(e)
    void writePersistentLog('WARN', 'Error shown to user (create event)', message, e)
    props.setApiErrors([message])
    props.setApiErrorDetails(captureErrorDetails(e))
    props.updateCreatingEvent(false)
  }
}

const createEventSubmitFailed = () => {
  Keyboard.dismiss()
}

const formSettings = {
  validate,
  onSubmitFail: createEventSubmitFailed,
  form: EVENT_CREATION_FORM_NAME
}

const withApiErrors = <U extends { fold?: unknown }>(obj: U): unknown =>
  withState('apiErrors', 'setApiErrors', [])((withState as any)('apiErrorDetails', 'setApiErrorDetails', undefined)(obj))
const nothingWhenNoErrors = branch(compose(
  isEmpty,
  reject(isNil),
  flatten,
  defaultTo([]),
  values,
  pick(['formErrors', 'apiErrors'])),
  nothingAsClass)

const withBoatClasses = compose(
  withStateHandlers(null, {
    setBoatClasses: always(objOf('boatClasses')),
  }),
  lifecycle({
    componentDidMount() {
      selfTrackingApi().requestBoatClasses().then((boatClasses: BoatClassesBody[]) => {
        this.props.setBoatClasses(boatClasses)
      }).catch((err) => {
        showErrorAlert(I18n.t('error_load_boat_classes'), getErrorDisplayMessage(err), err)
      })
    }
  }))

const withDatePickerName = withState('datePickerName', 'setDatePickerName', null)

const arrowUp = icon({
  source: Images.courseConfig.arrowUp,
  style: { justifyContent: 'flex-end', height: 25 },
  iconStyle: { height: 12, tintColor: $declineColor } })

const detailsRow = (fromClass(ErrorDetails) as any).contramap((props: any) => ({ details: props.apiErrorDetails }))

const errorText = Component(props => compose(
  fold(props),
  (rows: any): any => (concat as any)((concat as any)(arrowUp, rows), detailsRow),
  view({ style: styles.errorsContainer }),
  reduce(concat, nothing()),
  map(text({ style: styles.errorText })),
  reject(isNil),
  concat(props.apiErrors))(
  props.formErrors))

const createButton = Component(
  (props: any) => compose(
    fold(props),
    view({ style: { backgroundColor: $LightBlue }}),
  )(
  textButton({
    style: styles.createButton,
    textStyle: styles.createButtonText,
    onPress: props.handleSubmit(createEvent(props)),
    isLoading: props.isCreatingEvent},
    text({}, I18n.t('caption_create'))))
)

export default Component(
  (props: Object) => compose(
    fold(props),
    withBoatClasses,
    withApiErrors,
    withDatePickerName,
    connect(
      mapStateToProps,
      { createEventActionQueue, updateCreatingEvent },
      null,
      {
        pure: true,
        areStatePropsEqual: equals
      }),
    reduxForm(formSettings),
    keyboardAvoidingView({ behavior: Platform.OS === 'ios' ? 'padding' : null }),
    scrollView({ style: styles.container, keyboardShouldPersistTaps: 'always', ref: props.setScrollViewRef }),
    view({ style: styles.content }),
    reduce(concat, nothing()))([
      BasicsSetup,
      TypeAndBoatClass,
      RacesAndScoring,
      createButton,
      nothingWhenNoErrors(errorText)
    ]))
