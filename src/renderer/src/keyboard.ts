import { isGlobalShortcut } from '../../shared/contract'
import type { ShortcutAction } from '../../shared/contract'

const isMac = /Mac/.test(navigator.userAgent)
// Shortcuts save Backspace as `delete`; Windows uses only Backspace, macOS also accepts fn+delete.
export const deleteKeyLabel = isMac ? 'Delete' : 'Backspace'

function workspaceKey(event: KeyboardEvent) {
  const key = event.key.toLowerCase()
  if (key === 'backspace') return 'delete'
  if (key === 'delete' && !isMac) return 'forward-delete'
  return key.replace(/^arrow(?=up$|down$)/, '')
}

export function matchesShortcut(event: KeyboardEvent, shortcut: string) {
  const parts = shortcut.toLowerCase().split('+')
  const key = parts.at(-1)
  const modifier = parts[0]
  const pressedKey = workspaceKey(event)
  const commandPressed = event.ctrlKey || event.metaKey

  if (key !== pressedKey || event.shiftKey !== parts.includes('shift') || event.altKey !== parts.includes('alt')) {
    return false
  }
  if (modifier === 'mod') return commandPressed
  if (modifier === 'ctrl') return event.ctrlKey && !event.metaKey
  if (modifier === 'cmd') return event.metaKey && !event.ctrlKey
  return false
}

export function captureShortcut(event: KeyboardEvent, action: ShortcutAction) {
  if (!(event.ctrlKey || event.metaKey)) return ''
  const key = workspaceKey(event)
  if (!/^(?:enter|delete|up|down|[a-z])$/.test(key)) return ''
  const shortcut = ['mod', ...(event.shiftKey ? ['shift'] : []), ...(event.altKey ? ['alt'] : []), key].join('+')
  return isGlobalShortcut(action, shortcut) ? shortcut : ''
}

export function formatShortcut(shortcut: string) {
  return shortcut.split('+').map((part) => {
    if (part === 'mod') return 'Ctrl/Cmd'
    if (part === 'ctrl') return 'Ctrl'
    if (part === 'cmd') return 'Cmd'
    if (part === 'shift') return 'Shift'
    if (part === 'alt') return 'Alt'
    return part === 'delete' ? deleteKeyLabel : part[0]?.toUpperCase() + part.slice(1)
  }).join('+')
}

// Global shortcuts keep the exact modifier pressed so macOS Ctrl and Cmd combinations stay distinct.
export function captureGlobalShortcut(event: KeyboardEvent) {
  // The physical key code keeps `/` stable when Shift turns it into `?` on the keyboard layout.
  const key = event.code === 'Slash' ? '/' : event.key.toLowerCase()
  if (key !== '/' && (!/^[a-z]$/.test(key) || !(event.shiftKey || event.altKey))) return ''
  const modifier = isMac
    ? event.metaKey && !event.ctrlKey ? 'cmd' : event.ctrlKey && !event.metaKey ? 'ctrl' : ''
    : event.ctrlKey && !event.metaKey ? 'ctrl' : ''
  if (!modifier) return ''
  return [modifier, ...(event.shiftKey ? ['shift'] : []), ...(event.altKey ? ['alt'] : []), key].join('+')
}
