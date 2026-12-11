import React from 'react'
import { Alert, TouchableOpacity } from 'react-native'
import TestRenderer, { act } from 'react-test-renderer'
import { Provider } from 'react-redux'
import { applyMiddleware, createStore } from 'redux'
import thunk from 'redux-thunk'
import I18n from 'i18n'
import Login from 'containers/authentication/Login'
import FormNationalityPicker from 'components/form/FormNationalityPicker'
import ErrorDetails from 'components/ErrorDetails'
import { writePersistentLog, readPersistentLogs } from '../PersistentLog'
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

test('offline Login records the operational error and offers a labelled recent-log fallback without fabricating a specific exception', async () => {
  await setDiagnosticSetting('errorDetails', true)
  ;(readPersistentLogs as jest.Mock).mockResolvedValue('recent trace')
  const root = renderLogin(false).root
  await act(async () => { await root.findAllByType('MockTextButton' as any)[0].props.onPress() })
  expect(mockLogin).not.toHaveBeenCalled()
  expect(writePersistentLog).toHaveBeenCalledWith('WARN', 'Error shown to user (login)', I18n.t('error_network_required_snackbar'))
  const details = root.findByType(ErrorDetails)
  expect(details.props.details).toBeNull()
  const toggle = details.findByType(TouchableOpacity)
  await act(async () => { await toggle.props.onPress() })
  expect(alert).toHaveBeenCalledWith(I18n.t('caption_error_details'),
    expect.stringContaining(I18n.t('error_recent_diagnostics_notice')), expect.any(Array))
  expect(alert.mock.calls[0][1]).toContain('recent trace')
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
  expect(alert.mock.calls[1][1]).toContain('UNAVAILABLE')
  expect(alert.mock.calls[1][1]).not.toContain('PRIVATE_SELECTOR_PERSON')
  act(() => { alert.mock.calls[1][2]?.[0].onPress?.() })
  expect(mockClipboard).toHaveBeenCalledWith(alert.mock.calls[1][1])
})
