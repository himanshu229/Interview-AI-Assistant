// Development-only answer timings, matched to the main-process `[latency] main` line by request ID.
// Renderer and main clocks are separate, so each side reports durations from its own start time.
interface AnswerTiming {
  requestId: string
  kind: string
  start: number
  firstDelta?: number
  firstVisible?: number
  flushStart?: number | undefined
  frames: number
  renderTotal: number
  renderMax: number
}

const enabled = import.meta.env.DEV
let active: AnswerTiming | null = null

const elapsed = (from: number, to: number | undefined) => to === undefined ? '-' : `${(to - from).toFixed(1)}ms`

export const answerLatency = {
  start(requestId: string, kind: string) {
    if (enabled) active = { requestId, kind, start: performance.now(), frames: 0, renderTotal: 0, renderMax: 0 }
  },
  delta(requestId: string) {
    if (active?.requestId === requestId) active.firstDelta ??= performance.now()
  },
  // Called just before a batched answer update is handed to React.
  flush(requestId: string) {
    if (active?.requestId === requestId) active.flushStart = performance.now()
  },
  // Called from a layout effect once React has written the update to the DOM.
  rendered(requestId: string, textVisible: boolean) {
    if (active?.requestId !== requestId || active.flushStart === undefined) return
    const now = performance.now()
    const duration = now - active.flushStart
    active.flushStart = undefined
    active.frames += 1
    active.renderTotal += duration
    active.renderMax = Math.max(active.renderMax, duration)
    if (textVisible) active.firstVisible ??= now
  },
  finish(requestId: string, outcome: string) {
    if (active?.requestId !== requestId) return
    const timing = active
    active = null
    const averageRender = timing.frames ? timing.renderTotal / timing.frames : 0
    console.info(`[latency] renderer ${timing.kind} ${requestId.slice(0, 8)} ${outcome} ` +
      `firstDelta=${elapsed(timing.start, timing.firstDelta)} firstVisible=${elapsed(timing.start, timing.firstVisible)} ` +
      `total=${elapsed(timing.start, performance.now())} frames=${timing.frames} ` +
      `renderAvg=${averageRender.toFixed(1)}ms renderMax=${timing.renderMax.toFixed(1)}ms`)
  }
}
