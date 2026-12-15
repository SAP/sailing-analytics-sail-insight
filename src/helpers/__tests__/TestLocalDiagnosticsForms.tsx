import React from 'react'
import { Alert } from 'react-native'
import TestRenderer, { act } from 'react-test-renderer'
import { Provider } from 'react-redux'
import { applyMiddleware, createStore } from 'redux'
import thunk from 'redux-thunk'
import I18n from 'i18n'
import Login from 'containers/authentication/Login'
import FormNationalityPicker from 'components/form/FormNationalityPicker'
import ErrorDetails from 'components/ErrorDetails'
import { writePersistentLog, readPersistentLogs } from '../PersistentLog'
import { errorDetailsButton, showTechnicalErrorDetails } from '../errorAlert'
import { setDiagnosticSetting } from '../diagnosticSettings'

const mockLogin = jest.fn()
const mockCountryCodes = jest.fn()
const mockClipboard = jest.fn()
jest.mock('actions/auth', () => ({ login: (...args: any[]) => () => mockLogin(...args) }))
jest.mock('actions/user', () => ({ fetchUserInfo: () => ({ type: 'X' }), syncEventList: () => ({ type: 'X' }) }))
jest.mock('actions/inventory', () => ({ loadMarkProperties: () => ({ type: 'X' }) }))
jest.mock('api', () => ({ selfTrackingApi: () => ({ requestCountryCodes: () => mockCountryCodes() }) }))
jest.mock('react-native-linear-gradient', () => ({ children }: any) => children)
jest.mock('react-native-shapes', () => ({ Chevron: () => null }))
jest.mock('react-native-picker-select', () => () => null)
jest.mock('react-native-extended-stylesheet', () => ({ create: (styles: any) => styles, value: () => 0 }))
jest.mock('components/ScrollContentView', () => ({ children }: any) => children)
jest.mock('components/EulaLink', () => () => null)
jest.mock('components/TextInput', () => (props: any) => {
  const { createElement } = require('react')
  return createElement('MockTextInput', { ...props, inputRef: undefined })
})
jest.mock('components/TextButton', () => (props: any) => {
  const { createElement } = require('react')
  return createElement('MockTextButton', props, props.children)
})
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true, default: { multiGet: async () => [], setItem: async () => undefined },
}))
jest.mock('@react-native-clipboard/clipboard', () => ({
  __esModule: true, default: { setString: (value: string) => mockClipboard(value) },
}))
jest.mock('../PersistentLog', () => ({ writePersistentLog: jest.fn(), readPersistentLogs: jest.fn() }))

let renderer: TestRenderer.ReactTestRenderer | undefined
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined)
beforeEach(async () => { jest.clearAllMocks(); await setDiagnosticSetting('errorDetails', false) })
afterEach(() => {
  if (renderer) act(() => renderer?.unmount())
  renderer = undefined
})
const renderLogin = (online: boolean) => {
  const store = createStore(() => ({ network: { isConnected: online } }), applyMiddleware(thunk))
  act(() => {
    renderer = TestRenderer.create(
      <Provider store={store}><Login {...({ navigation: { reset: jest.fn(), navigate: jest.fn() } } as any)} /></Provider>,
    )
  })
  return renderer!
}

test('offline Login previews an excerpt and explicitly copies the full app log export', async () => {
  await setDiagnosticSetting('errorDetails', true)
  const logs = 'first entry' + 'x'.repeat(6100) + 'last entry'
  ;(readPersistentLogs as jest.Mock).mockResolvedValue(logs)
  const root = renderLogin(false).root
  await act(async () => { await root.findAllByType('MockTextButton' as any)[0].props.onPress() })
  expect(mockLogin).not.toHaveBeenCalled()
  expect(writePersistentLog).toHaveBeenCalledWith('WARN', 'Error shown to user (login)', I18n.t('error_network_required_snackbar'))
  const details = root.findByType(ErrorDetails)
  expect(details.props.details).toBeNull()
  const toggle = details.findByProps({ testID: 'e2e-error-details-toggle' })
  expect(readPersistentLogs).not.toHaveBeenCalled()
  await act(async () => { toggle.props.onPress() })
  const rendered = JSON.stringify(renderer?.toJSON())
  expect(rendered).toContain(I18n.t('app_logs_context'))
  expect(rendered).toContain('last entry')
  expect(rendered).not.toContain('first entry')
  expect(alert).not.toHaveBeenCalled()
  const copy = details.findByProps({ testID: 'e2e-error-details-copy' })
  expect(copy.props.accessibilityLabel).toBe(I18n.t('caption_copy_full_logs'))
  act(() => { copy.props.onPress() })
  expect(mockClipboard).toHaveBeenCalledWith(logs)
  expect(copy.props.accessibilityLabel).toBe(I18n.t('text_diagnostics_copied_to_clipboard'))
  expect(alert).not.toHaveBeenCalled()
})

test('enabled details remain hidden when there is no form error', async () => {
  await setDiagnosticSetting('errorDetails', true)
  act(() => { renderer = TestRenderer.create(<ErrorDetails />) })
  expect(renderer?.toJSON()).toBeNull()
})

test('inline fallback does not offer Copy for empty or unreadable logs', async () => {
  await setDiagnosticSetting('errorDetails', true)
  ;(readPersistentLogs as jest.Mock).mockResolvedValueOnce('').mockRejectedValueOnce(new Error('storage'))
  act(() => { renderer = TestRenderer.create(<ErrorDetails details={null} />) })
  const toggle = renderer!.root.findByProps({ testID: 'e2e-error-details-toggle' })
  for (const key of ['app_logs_empty', 'app_logs_unavailable']) {
    await act(async () => { toggle.props.onPress() })
    const rendered = JSON.stringify(renderer?.toJSON())
    expect(rendered).toContain(I18n.t(key))
    expect(rendered).not.toContain(I18n.t('app_logs_context'))
    expect(rendered).not.toContain(I18n.t('app_logs_preview'))
    expect(renderer!.root.findAllByProps({ testID: 'e2e-error-details-copy' })).toHaveLength(0)
    act(() => { toggle.props.onPress() })
  }
  expect(alert).not.toHaveBeenCalled()
  expect(mockClipboard).not.toHaveBeenCalled()
})

test('native fallback keeps the Details label and only offers Copy for available logs', async () => {
  await setDiagnosticSetting('errorDetails', true)
  ;(readPersistentLogs as jest.Mock).mockResolvedValueOnce('general example').mockResolvedValueOnce('')
    .mockRejectedValueOnce(new Error('storage'))
  expect(errorDetailsButton()?.text).toBe(I18n.t('caption_error_details'))
  await showTechnicalErrorDetails()
  await showTechnicalErrorDetails()
  await showTechnicalErrorDetails()
  for (const [index, [title, body, buttons]] of alert.mock.calls.entries()) {
    expect(title).toBe(I18n.t('caption_error_details'))
    if (index === 0) expect(body).toContain(I18n.t('app_logs_context'))
    else expect(body).toBe(I18n.t(index === 1 ? 'app_logs_empty' : 'app_logs_unavailable'))
    expect(buttons?.[0].text).toBe(I18n.t(index ? 'caption_ok' : 'caption_copy_full_logs'))
  }
  expect(alert.mock.calls[0][1]).toContain('general example')
  expect(alert.mock.calls[1][1]).toContain(I18n.t('app_logs_empty'))
  expect(alert.mock.calls[2][1]).toContain(I18n.t('app_logs_unavailable'))
  expect(mockClipboard).not.toHaveBeenCalled()
})

test('rejected Login keeps no new raw error state when disabled and only a bounded safe snapshot when enabled', async () => {
  const serverError = Object.assign(new Error('Rejected'), {
    status: 401,
    data: JSON.stringify({ authorName: 'PRIVATE_LOGIN_PERSON', errorCode:'DENIED', description:'x'.repeat(5000) }),
  })
  const root = renderLogin(true).root
  const [username, password] = root.findAllByType('MockTextInput' as any)
  act(() => { username.props.onChangeText('user'); password.props.onChangeText('pw') })
  mockLogin.mockRejectedValue(serverError)
  await act(async () => { await password.props.onSubmitEditing() })
  const form = root.findByType((Login as any).WrappedComponent)
  expect(form.instance.state).not.toHaveProperty('rawError')
  expect(form.instance.state.errorDetails).toBeUndefined()
  expect(root.findByType(ErrorDetails).props.details).toBeUndefined()
  await setDiagnosticSetting('errorDetails', true)
  await act(async () => { await password.props.onSubmitEditing() })
  const snapshot = form.instance.state.errorDetails
  expect(typeof snapshot).toBe('string')
  expect(snapshot).toContain('DENIED')
  expect(snapshot).not.toContain('PRIVATE_LOGIN_PERSON')
  expect(snapshot.length).toBeLessThan(2500)
  expect(root.findByType(ErrorDetails).props.details).toBe(snapshot)
})

test('nationality selector logs a caught error without changing the existing alert copy; details copy the safe exception', async () => {
  await setDiagnosticSetting('errorDetails', true)
  const err = Object.assign(new Error('No country list'), { status: 503,
    data: { authorName: 'PRIVATE_SELECTOR_PERSON', errorCode: 'UNAVAILABLE' } })
  mockCountryCodes.mockRejectedValueOnce(err)
  const props: any = { input: { value: '' }, meta: {} }
  await act(async () => { renderer = TestRenderer.create(<FormNationalityPicker {...props} />) })
  expect(writePersistentLog).toHaveBeenCalledWith('WARN', 'Error shown to user (alert)',
    I18n.t('error_load_nationalities'), I18n.t('error_unknown'), err)
  expect(alert.mock.calls[0].slice(0, 2)).toEqual([
    I18n.t('error_load_nationalities'), I18n.t('error_unknown'),
  ])
  await act(async () => { await alert.mock.calls[0][2]?.[0].onPress?.() })
  expect(alert.mock.calls[1][0]).toBe(I18n.t('caption_error_details'))
  expect(alert.mock.calls[1][2]?.[0].text).toBe(I18n.t('caption_copy_error_details'))
  expect(readPersistentLogs).not.toHaveBeenCalled()
  expect(alert.mock.calls[1][1]).toContain('UNAVAILABLE')
  expect(alert.mock.calls[1][1]).not.toContain('PRIVATE_SELECTOR_PERSON')
  act(() => { alert.mock.calls[1][2]?.[0].onPress?.() })
  expect(mockClipboard).toHaveBeenCalledWith(alert.mock.calls[1][1])
})
