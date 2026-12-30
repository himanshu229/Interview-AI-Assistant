import type { EasyInputMessage, ResponseInput } from 'openai/resources/responses/responses'
import type { Session } from '../shared/contract'

// Enough for a chain of follow-up questions while keeping each request small and fast.
const maxExchanges = 3
const maxQuestionLength = 2_000
const maxAnswerLength = 6_000

interface Exchange {
  question: string
  answer: string
}

// Kept in memory for the session only, never saved.
const exchangesBySession = new WeakMap<Session, Exchange[]>()

function shorten(text: string, limit: number) {
  return text.length > limit ? `${text.slice(0, limit)}...` : text
}

// Earlier questions with the answers the user saw, oldest first, followed by the current input.
export function withPreviousExchanges(session: Session, input: string | ResponseInput): ResponseInput {
  const previous = (exchangesBySession.get(session) ?? []).filter(({ answer }) => answer.trim()).slice(-maxExchanges)
  const messages = previous.flatMap(({ question, answer }): EasyInputMessage[] => [
    { role: 'user', content: shorten(question, maxQuestionLength) },
    { role: 'assistant', content: shorten(answer, maxAnswerLength) }
  ])
  return [...messages, ...(typeof input === 'string' ? [{ role: 'user' as const, content: input }] : input)]
}

// Returns a function that adds streamed text, so an answer that stops early still gives context.
export function recordExchange(session: Session, question: string) {
  const exchange: Exchange = { question, answer: '' }
  const answered = (exchangesBySession.get(session) ?? []).filter(({ answer }) => answer.trim())
  exchangesBySession.set(session, [...answered.slice(1 - maxExchanges), exchange])
  return (text: string) => { exchange.answer += text }
}
