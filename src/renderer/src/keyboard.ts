export function matchesShortcut(event: KeyboardEvent, shortcut: string) {
  const parts = shortcut.toLowerCase().split('+')
  const key = parts.at(-1)
  const modifier = parts[0]
  const pressedKey = event.key.toLowerCase() === 'backspace' ? 'delete' : event.key.toLowerCase()
  const commandPressed = event.ctrlKey || event.metaKey

  if (key !== pressedKey || event.shiftKey !== parts.includes('shift') || event.altKey !== parts.includes('alt')) {
    return false
  }
  if (modifier === 'mod') return commandPressed
  if (modifier === 'ctrl') return event.ctrlKey && !event.metaKey
  if (modifier === 'cmd') return event.metaKey && !event.ctrlKey
  return false
}

export function captureShortcut(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey)) return ''
  const key = event.key.toLowerCase() === 'backspace' ? 'delete' : event.key.toLowerCase()
  if (!/^(?:enter|delete|[a-z])$/.test(key)) return ''
  return ['mod', ...(event.shiftKey ? ['shift'] : []), ...(event.altKey ? ['alt'] : []), key].join('+')
}

export function formatShortcut(shortcut: string) {
  return shortcut.split('+').map((part) => {
    if (part === 'mod') return 'Ctrl/Cmd'
    if (part === 'ctrl') return 'Ctrl'
    if (part === 'cmd') return 'Cmd'
    if (part === 'shift') return 'Shift'
    if (part === 'alt') return 'Alt'
    return part === 'delete' ? 'Delete' : part[0]?.toUpperCase() + part.slice(1)
  }).join('+')
}
