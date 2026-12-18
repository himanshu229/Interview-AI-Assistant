// Answer latency benchmark against the live OpenAI API, using the app's real request pipeline.
//
//   OPENAI_API_KEY=sk-... npx tsx scripts/benchmark-answers.mts --model gpt-5-mini [options]
//
// Options:
//   --model <id>        Model to test (required). Use the same model for before/after comparisons.
//   --effort <value>    auto | fastest | low | medium | high | default (default: auto)
//   --lengths <list>    Comma-separated response lengths (default: Short,Balanced,Detailed)
//   --runs <n>          Runs per question and length (default: 2). Medians are reported.
//   --image <path>      PNG/JPEG screenshot of a coding problem for test 7 (optional).
//   --legacy            Reproduce the previous pipeline: model-default reasoning, and Short answers shown
//                       only after completion. (The old over-75-word rewrite call is not repeated, so legacy
//                       Short timings are a lower bound.)
//
// Results depend on network conditions and OpenAI load; run before/after back to back and repeat.
// Prompt caching only applies once instructions reach about 1,024 tokens, so a long job description is
// needed to see cached input tokens.
import { readFileSync } from 'node:fs'
import type { ResponseUsage } from 'openai/resources/responses/responses'
import { responseLengths } from '../src/shared/contract'
import type { ReasoningPreference, Session } from '../src/shared/contract'
import { answer, chooseReasoningEffort, isDemandingQuestion, screenshotInput, sessionInstructions } from '../src/main/openai'
import type { LatencyTrace } from '../src/main/latency'
import { buildTranscriptQuestion } from '../src/renderer/src/transcript'

const args = process.argv.slice(2)
const option = (name: string) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : undefined
}
const apiKey = process.env.OPENAI_API_KEY
const model = option('model')
if (!apiKey || !model) {
  console.error('Set OPENAI_API_KEY and pass --model <id>.')
  process.exit(1)
}
const legacy = args.includes('--legacy')
const effortPreference = (legacy ? 'default' : option('effort') ?? 'auto') as ReasoningPreference
const lengths = (option('lengths') ?? responseLengths.join(',')).split(',') as Session['config']['responseLength'][]
const runs = Number(option('runs') ?? 2)
const imagePath = option('image')

const transcriptQuestion = buildTranscriptQuestion([
  'Thanks for joining. We will start with some background on the platform team and the services we own.',
  'Most of our backend is Java with Spring Boot, and the frontend is React with TypeScript.',
  'We have had issues with latency under load and some flaky integration tests.',
  'So, given a service that calls three downstream APIs, how would you reduce its tail latency and make it resilient when one dependency is slow?'
].map((text, index) => ({
  id: String(index), source: 'system' as const, timestamp: index * 8_000, text, generation: 0, isFinal: true
})))
if ('error' in transcriptQuestion) throw new Error(transcriptQuestion.error)

const questions: { name: string; text: string; input: string | ReturnType<typeof screenshotInput> }[] = [
  { name: '1 definition', text: 'What is React?' },
  { name: '2 example', text: 'Explain useEffect with an example.' },
  { name: '3 comparison', text: 'What is the difference between Promise.all and Promise.allSettled?' },
  { name: '4 concepts', text: 'Explain Java multithreading and race conditions.' },
  { name: '5 design', text: 'Design a scalable API gateway.' },
  { name: '6 transcript', text: transcriptQuestion.question }
].map((question) => ({ ...question, input: question.text }))
if (imagePath) {
  const type = imagePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
  const url = `data:${type};base64,${readFileSync(imagePath).toString('base64')}`
  questions.push({ name: '7 screenshot', text: '', input: screenshotInput(url) })
}

interface Measurement {
  firstText?: number
  visible?: number
  total?: number
  usage?: ResponseUsage
  error?: string
}

async function measure(key: string, modelId: string, session: Session, question: (typeof questions)[number]) {
  const isScreenshot = typeof question.input !== 'string'
  const measurement: Measurement = {}
  const trace: LatencyTrace = {
    mark() {}, detail() {}, finish() {},
    usage(usage) { if (usage) measurement.usage = usage }
  }
  const start = performance.now()
  try {
    await answer(key, {
      model: modelId, input: question.input,
      instructions: sessionInstructions(session, isScreenshot),
      reasoningEffort: chooseReasoningEffort(modelId, effortPreference, isScreenshot || isDemandingQuestion(question.text)),
      cacheKey: `nexora-${session.id}`
    }, new AbortController().signal, () => { measurement.firstText ??= performance.now() - start }, trace)
    measurement.total = performance.now() - start
    measurement.visible = legacy && session.config.responseLength === 'Short' ? measurement.total : measurement.firstText
  } catch (error) {
    measurement.error = error instanceof Error ? error.message : String(error)
  }
  return measurement
}

function median(values: (number | undefined)[]) {
  const sorted = values.filter((value): value is number => value !== undefined).sort((a, b) => a - b)
  if (!sorted.length) return '-'
  const middle = Math.floor(sorted.length / 2)
  const value = sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
  return Math.round(value)
}

console.log(`model=${model} effort=${effortPreference} mode=${legacy ? 'legacy' : 'current'} runs=${runs}`)
const rows: Record<string, string | number>[] = []
for (const responseLength of lengths) {
  const session: Session = {
    id: `benchmark-${responseLength}`, style: 'Script + bullets', natural: true, startedAt: Date.now(),
    config: { company: 'Example Corp', position: 'Senior Software Engineer', instructions: '', jobDescription: '', responseLength }
  }
  for (const question of questions) {
    const results: Measurement[] = []
    for (let run = 0; run < runs; run++) results.push(await measure(apiKey, model, session, question))
    rows.push({
      length: responseLength,
      question: question.name,
      'firstText ms': median(results.map((result) => result.firstText)),
      'visible ms': median(results.map((result) => result.visible)),
      'total ms': median(results.map((result) => result.total)),
      input: median(results.map((result) => result.usage?.input_tokens)),
      cached: median(results.map((result) => result.usage?.input_tokens_details?.cached_tokens)),
      output: median(results.map((result) => result.usage?.output_tokens)),
      reasoning: median(results.map((result) => result.usage?.output_tokens_details?.reasoning_tokens)),
      errors: results.filter((result) => result.error).length
    })
    const failure = results.find((result) => result.error)?.error
    if (failure) console.warn(`${responseLength} / ${question.name}: ${failure}`)
  }
}
console.table(rows)
