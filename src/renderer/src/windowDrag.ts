// Moves the window when the user drags any empty area. The main process follows the cursor between `start`
// and `end`, so dragging works the same on macOS and Windows without relying on CSS drag regions, which stopped
// moving the window for users after Invisible (content protection) became the default.
const interactive = [
  'button', 'a', 'input', 'textarea', 'select', 'option', 'label', 'summary', '[role="button"]', '[contenteditable]',
  // Text the user may want to select and copy.
  '.markdown', '.transcript-flow', '.error-notice', '.code-block', '.notes-reader'
].join(', ')
const dragThreshold = 4
const scrollbarSize = 14

function onScrollbar(element: Element, event: PointerEvent) {
  const { left, top, right, bottom } = element.getBoundingClientRect()
  const scrollsVertically = element.scrollHeight > element.clientHeight
  const scrollsHorizontally = element.scrollWidth > element.clientWidth
  return (scrollsVertically && event.clientX >= right - scrollbarSize && event.clientX <= right) ||
    (scrollsHorizontally && event.clientY >= bottom - scrollbarSize && event.clientY <= bottom) ||
    event.clientX < left || event.clientY < top
}

export function enableWindowDrag() {
  let pressed: { pointerId: number; x: number; y: number; target: Element } | null = null
  let dragging = false

  const stop = () => {
    if (dragging) {
      dragging = false
      document.documentElement.classList.remove('window-dragging')
      void window.desktop.dragWindow('end').catch(() => undefined)
    }
    pressed = null
  }

  document.addEventListener('pointerdown', (event) => {
    const target = event.target
    if (event.button !== 0 || !event.isPrimary || event.pointerType !== 'mouse' || !(target instanceof Element) ||
        target.closest(interactive) || onScrollbar(target, event)) return
    pressed = { pointerId: event.pointerId, x: event.screenX, y: event.screenY, target }
  })

  document.addEventListener('pointermove', (event) => {
    if (!pressed || dragging || event.pointerId !== pressed.pointerId) return
    if (Math.hypot(event.screenX - pressed.x, event.screenY - pressed.y) < dragThreshold) return
    // A small threshold keeps plain clicks, such as focusing the response panel, working as before.
    dragging = true
    window.getSelection()?.removeAllRanges()
    document.documentElement.classList.add('window-dragging')
    try {
      pressed.target.setPointerCapture(pressed.pointerId)
    } catch {
      // The element may have been removed; the drag still ends on pointerup or blur.
    }
    void window.desktop.dragWindow('start').catch(stop)
  })

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    document.addEventListener(type, (event) => {
      if (event.pointerId === pressed?.pointerId) stop()
    })
  }
  window.addEventListener('blur', stop)
}
