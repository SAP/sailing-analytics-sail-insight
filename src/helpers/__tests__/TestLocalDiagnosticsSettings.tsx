import React from 'react'
import { Alert } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'
import I18n from 'i18n'
import { readPersistentLogs } from '../PersistentLog'
import TestRenderer, { act } from 'react-test-renderer'
import LocalDiagnosticsSettings from 'components/LocalDiagnosticsSettings'

// Writes stay pending until the test releases them, so the second tap
// happens while the first setting is still being stored.
const mockWrites: { key: string, value: string, done: () => void }[] = []
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    multiGet: async (keys: string[]) => keys.map(k => [k, null]),
    setItem: (key: string, value: string) => new Promise<void>(resolve =>
      mockWrites.push({ key, value, done: resolve })),
  },
}))
jest.mock('@react-native-clipboard/clipboard', () => ({ __esModule: true, default: { setString: jest.fn() } }))
jest.mock('components/EditItemSwitch', () => (props: any) =>
  require('react').createElement('MockSwitch', props))
jest.mock('components/TextButton', () => (props: any) =>
  require('react').createElement('MockTextButton', props, props.children))
jest.mock('components/Text', () => (props: any) =>
  require('react').createElement('MockText', props, props.children))
jest.mock('helpers/PersistentLog', () => ({ readPersistentLogs: jest.fn() }))
jest.mock('containers/ExpertSettings/styles', () => ({}))

const flush = () => act(async () => { await new Promise<void>(resolve => setImmediate(() => resolve())) })
const switches = (tree: TestRenderer.ReactTestRenderer) => {
  const byId = (id: string) => tree.root.find(n => (n.type as unknown) === 'MockSwitch' && n.props.testID === id)
  return { logging: byId('e2e-local-logging-switch'), details: byId('e2e-show-error-details-switch') }
}

beforeEach(() => { mockWrites.length = 0 })

test('quick taps on both independent switches store and show both values', async () => {
  let tree!: TestRenderer.ReactTestRenderer
  act(() => { tree = TestRenderer.create(<LocalDiagnosticsSettings />) })
  await flush()

  // Second tap arrives while the first write is still in flight.
  act(() => { switches(tree).logging.props.onSwitchValueChange(false) })
  await flush()
  act(() => { switches(tree).details.props.onSwitchValueChange(true) })
  await flush()

  expect(mockWrites.map(w => [w.key, w.value])).toEqual([
    ['@sail-insight/diagnostics/localLogging', 'false'],
    ['@sail-insight/diagnostics/errorDetails', 'true'],
  ])
  mockWrites.forEach(w => w.done())
  await flush()
  await flush()

  expect(switches(tree).logging.props.switchValue).toBe(false)
  expect(switches(tree).details.props.switchValue).toBe(true)
  act(() => tree.unmount())
})

test('reopening Expert Settings waits for a write started by the previous screen', async () => {
  let tree!: TestRenderer.ReactTestRenderer
  act(() => { tree = TestRenderer.create(<LocalDiagnosticsSettings />) })
  await flush()
  const next = !switches(tree).logging.props.switchValue
  act(() => { switches(tree).logging.props.onSwitchValueChange(next) })
  await flush()
  act(() => tree.unmount())
  act(() => { tree = TestRenderer.create(<LocalDiagnosticsSettings />) })
  await flush()
  expect(tree.root.findAllByType('MockSwitch' as any)).toHaveLength(0)
  mockWrites[0].done()
  await flush()
  expect(switches(tree).logging.props.switchValue).toBe(next)
  act(() => tree.unmount())
})

test('copy shows a checkmark without an alert; empty and failed copies never confirm', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined)
  const read = readPersistentLogs as jest.Mock
  read.mockResolvedValueOnce('safe log').mockResolvedValueOnce('').mockRejectedValueOnce(new Error('read'))
  let tree!: TestRenderer.ReactTestRenderer
  try {
    act(() => { tree = TestRenderer.create(<LocalDiagnosticsSettings />) })
    await flush()
    const button = () => tree.root.find(n => (n.type as unknown) === 'MockTextButton')
    await act(async () => { await button().props.onPress() })
    expect(button().props.children).toBe('✓')
    expect(Clipboard.setString).toHaveBeenCalledWith('safe log')
    expect(alert).not.toHaveBeenCalled()
    await act(async () => { await button().props.onPress() })
    expect(button().props.children).toBe(I18n.t('caption_copy_local_diagnostics'))
    expect(alert).toHaveBeenCalledWith(I18n.t('error_diagnostics_empty'))
    await act(async () => { await button().props.onPress() })
    expect(button().props.children).toBe(I18n.t('caption_copy_local_diagnostics'))
    expect(alert).toHaveBeenLastCalledWith(I18n.t('error_copy_diagnostics'), I18n.t('error_copy_diagnostics_retry'))
  } finally {
    if (tree) act(() => tree.unmount())
    alert.mockRestore()
  }
})
