import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import I18n from 'i18n'

// Only app-owned controls use this. Native alert buttons close the alert.
export default function useCopyConfirmation() {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const clear = () => {
    if (timer.current !== undefined) clearTimeout(timer.current)
  }
  useEffect(() => () => {
    if (timer.current !== undefined) clearTimeout(timer.current)
  }, [])
  return {
    copied,
    reset: () => { clear(); setCopied(false) },
    confirm: () => {
      clear()
      setCopied(true)
      timer.current = setTimeout(() => setCopied(false), 1800)
      AccessibilityInfo.announceForAccessibility(I18n.t('text_diagnostics_copied_to_clipboard'))
    },
  }
}
