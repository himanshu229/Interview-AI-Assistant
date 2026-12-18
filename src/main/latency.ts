import type { ResponseUsage } from 'openai/resources/responses/responses'

export interface LatencyTrace {
  mark(stage: string): void
  usage(usage: ResponseUsage | undefined): void
  detail(name: string, value: string): void
  finish(outcome: string): void
}

const noTrace: LatencyTrace = { mark() {}, usage() {}, detail() {}, finish() {} }

// Development-only timing for one answer request. Only durations, token counts, and settings are logged,
// never the question, transcript, instructions, screenshot, or key.
export function createLatencyTrace(kind: string, requestId: string, enabled: boolean): LatencyTrace {
  if (!enabled) return noTrace
  const start = performance.now()
  const stages: string[] = []
  const details: string[] = []
  let finished = false
  return {
    mark(stage) {
      if (!stages.some((entry) => entry.startsWith(`${stage}=`))) {
        stages.push(`${stage}=${(performance.now() - start).toFixed(1)}ms`)
      }
    },
    usage(usage) {
      if (!usage) return
      details.push(`input=${usage.input_tokens}`, `cached=${usage.input_tokens_details?.cached_tokens ?? 0}`,
        `output=${usage.output_tokens}`, `reasoning=${usage.output_tokens_details?.reasoning_tokens ?? 0}`)
    },
    detail(name, value) {
      details.push(`${name}=${value}`)
    },
    finish(outcome) {
      if (finished) return
      finished = true
      console.info(`[latency] main ${kind} ${requestId.slice(0, 8)} ${outcome} ${stages.join(' ')} ` +
        `total=${(performance.now() - start).toFixed(1)}ms ${details.join(' ')}`.trim())
    }
  }
}
