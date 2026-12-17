import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { SelectionRect } from '../../shared/contract'
import { messageOf } from './store'

const minSelectionSize = 8

function toRect(start: { x: number; y: number }, end: { x: number; y: number }): SelectionRect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y)
  }
}

// Full-display overlay: drag with the left mouse button to choose the area to analyze; Escape cancels.
export function SelectionOverlay() {
  const start = useRef<{ x: number; y: number } | null>(null)
  const finished = useRef(false)
  const [rect, setRect] = useState<SelectionRect | null>(null)

  function finish(selection: SelectionRect | null) {
    if (finished.current) return
    finished.current = true
    window.desktop.finishSelection(selection).catch((error) => {
      // Main rejects too-small areas; keep the overlay open so the user can drag again.
      finished.current = false
      setRect(null)
      console.warn(messageOf(error))
    })
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function point(event: ReactPointerEvent) {
    return { x: event.clientX, y: event.clientY }
  }

  return (
    <div className={`selection-overlay ${rect ? 'selecting' : ''}`} role="application"
      aria-label="Drag to select a screenshot area. Press Escape to cancel."
      onContextMenu={(event) => {
        event.preventDefault()
        finish(null)
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || finished.current) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = point(event)
        setRect({ ...start.current, width: 0, height: 0 })
      }}
      onPointerMove={(event) => {
        if (start.current) setRect(toRect(start.current, point(event)))
      }}
      onPointerUp={(event) => {
        if (event.button !== 0 || !start.current) return
        const selection = toRect(start.current, point(event))
        start.current = null
        if (selection.width < minSelectionSize || selection.height < minSelectionSize) {
          setRect(null)
          return
        }
        setRect(selection)
        finish(selection)
      }}>
      {rect && (
        <div className="selection-rect" style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}>
          <span>{Math.round(rect.width)} × {Math.round(rect.height)}</span>
        </div>
      )}
    </div>
  )
}
