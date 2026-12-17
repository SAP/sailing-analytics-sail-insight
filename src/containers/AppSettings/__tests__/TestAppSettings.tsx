import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import AppSettings from '../index'
import { DEFAULT_SERVER_URL } from 'environment/init'
import { ExpertSettings } from 'navigation/Screens'

jest.mock('react-redux', () => ({ connect: () => (component: unknown) => component }))
jest.mock('actions/settings', () => ({}))
jest.mock('helpers/user', () => ({ getAppVersionText: () => 'Version 2.10.0' }))
jest.mock('services/CheckInService', () => ({ getDeviceId: () => 'test-device' }))
jest.mock('components/EditItemSwitch', () => () => null)
jest.mock('components/ScrollContentView', () => ({ children }: any) => children)
jest.mock('components/Text', () => () => null)
jest.mock('components/TextButton', () => (props: any) =>
  require('react').createElement('MockButton', props))
jest.mock('components/TextInput', () => (props: any) =>
  require('react').createElement('MockInput', props))
jest.mock('styles/commons', () => ({ button: {}, container: {} }))
jest.mock('../styles', () => ({}))

const Screen = AppSettings as React.ComponentType<any>
const custom = 'https://test.invalid'
const find = (tree: TestRenderer.ReactTestRenderer, type: string, id: string) =>
  tree.root.find(n => (n.type as unknown) === type && n.props.testID === id)

test('moves server editing and one-tap Expert Settings into the main settings screen', () => {
  const updateServerUrlSetting = jest.fn()
  const navigate = jest.fn()
  const props = { updateServerUrlSetting, navigation: { navigate } }
  let tree!: TestRenderer.ReactTestRenderer
  act(() => { tree = TestRenderer.create(<Screen {...props} serverUrl={DEFAULT_SERVER_URL} />) })
  try {
    const input = () => find(tree, 'MockInput', 'e2e-server-url').props
    const save = () => find(tree, 'MockButton', 'e2e-save-server-url').props.onPress()
    expect(input().placeholder).toBe(DEFAULT_SERVER_URL)
    expect(input().value).toBe('')
    act(() => input().onChangeText(' ' + custom + ' '))
    expect(updateServerUrlSetting).not.toHaveBeenCalled()
    act(save)
    expect(updateServerUrlSetting).toHaveBeenLastCalledWith(custom)
    act(() => tree.update(<Screen {...props} serverUrl={custom} />))
    expect(input().value).toBe(custom)
    for (const empty of ['', '   ']) {
      act(() => input().onChangeText(empty))
      act(save)
      expect(updateServerUrlSetting).toHaveBeenLastCalledWith(DEFAULT_SERVER_URL)
    }
    act(() => tree.update(<Screen {...props} serverUrl={DEFAULT_SERVER_URL} />))
    expect(input().value).toBe('')
    act(() => find(tree, 'MockButton', 'e2e-expert-settings-trigger').props.onPress())
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith(ExpertSettings)
  } finally { act(() => tree.unmount()) }
})
