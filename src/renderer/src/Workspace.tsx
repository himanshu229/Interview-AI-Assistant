import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MessageSquareText, Trash2 } from 'lucide-react'
import { maxQuestionLength } from '../../shared/contract'
import type { AudioTranscript, Snapshot } from '../../shared/contract'
import { AudioControls } from './audio/AudioControls'
import { messageOf, useApp } from './store'
import { ErrorNotice, Heading, IconButton, Spinner } from './ui'

const Answer = lazy(() => import('./Answer'))
const maxVisibleTranscripts = 100

function transcriptSource(source: AudioTranscript['source']) {
  return source === 'microphone' ? 'Microphone' : 'System Audio'
}

export function Workspace({ snapshot, audioSlot }: { snapshot: Snapshot; audioSlot: HTMLDivElement | null }) {
  const settingsOpen = useApp((state) => state.settingsOpen)
  const { settings, openAI } = snapshot
  const [question, setQuestion] = useState('')
  const [response, setResponse] = useState('')
  const [transcripts, setTranscripts] = useState<AudioTranscript[]>([])
  const [answering, setAnswering] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const output = useRef<HTMLDivElement>(null)
  const followOutput = useRef(true)
  const requestId = useRef('')
  const stream = useRef('')
  const frame = useRef<number | null>(null)
  const ready = openAI.status === 'connected' && openAI.models.includes(settings.model)
  const canSubmit = !answering && !settingsOpen

  useEffect(() => {
    const unsubscribe = window.desktop.onDelta((delta) => {
      if (requestId.current !== delta.requestId) return
      stream.current += delta.text
      if (frame.current === null) {
        frame.current = requestAnimationFrame(() => {
          setResponse(stream.current)
          frame.current = null
        })
      }
    })
    return () => {
      unsubscribe()
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    }
  }, [])

  useEffect(() => {
    const panel = output.current
    if (panel && followOutput.current) panel.scrollTop = panel.scrollHeight
  }, [response])

  useEffect(() => {
    if (!settingsOpen) input.current?.focus()
  }, [settingsOpen])

  async function submit() {
    if (!canSubmit) return
    if (!question.trim()) return setError('Type or dictate a question before submitting.')
    if (question.length > maxQuestionLength) return setError(`Shorten your question to ${maxQuestionLength} characters.`)
    if (!ready) return setError('Connect to OpenAI and choose a model in Settings.')
    setError('')
    requestId.current = crypto.randomUUID()
    followOutput.current = true
    stream.current = ''
    setResponse('')
    setAnswering(true)
    try {
      await window.desktop.ask({ question, requestId: requestId.current })
    } catch (error) {
      setError(messageOf(error))
    } finally {
      requestId.current = ''
      setResponse(stream.current)
      setAnswering(false)
    }
  }

  const addTranscript = useCallback((transcript: AudioTranscript) => {
    setTranscripts((previous) => {
      const last = previous.findLast((entry) => entry.source === transcript.source)
      if (last?.text.trim().toLowerCase() === transcript.text.trim().toLowerCase()) {
        return previous
      }
      return [...previous, transcript].slice(-maxVisibleTranscripts)
    })
  }, [])

  const audioError = useCallback((message: string) => setError(message), [])

  function addToQuestion(text: string) {
    const next = question.trim() ? `${question.trimEnd()}\n${text}` : text
    if (next.length > maxQuestionLength) {
      setError(`This transcript would exceed the ${maxQuestionLength}-character question limit.`)
      return
    }
    setQuestion(next)
    setError('')
    input.current?.focus()
  }

  return (
    <main className="workspace">
      {!ready && (
        <div className="session-banner">
          Set up OpenAI in Settings to ask questions and transcribe audio.
        </div>
      )}
      <section className="panel question-panel">
        <div className="flex items-center justify-between gap-3">
          <Heading icon={MessageSquareText}>Your question</Heading>
          <div className="flex items-center gap-2 hint">
            <kbd>Enter</kbd>Submit
            <IconButton title="Clear question" disabled={!question || answering} onClick={() => {
              setQuestion(''); input.current?.focus()
            }}><Trash2 size={15} /></IconButton>
          </div>
        </div>
        <textarea aria-label="Your question" ref={input} readOnly={answering}
          maxLength={maxQuestionLength} placeholder="Type your question here..."
          value={question} onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              if (!event.repeat) void submit()
            }
          }} />
      </section>
      {transcripts.length > 0 && (
        <section className="panel transcript-panel" aria-label="Captured audio transcripts">
          <div className="transcript-heading">Captured audio transcripts</div>
          <div className="transcript-list">
            {transcripts.map((transcript) => (
              <article className="transcript-entry" key={transcript.id}>
                <div className="transcript-meta">
                  <span>{transcriptSource(transcript.source)}</span>
                  <time dateTime={new Date(transcript.timestamp).toISOString()}>
                    {new Date(transcript.timestamp).toLocaleString()}
                  </time>
                </div>
                <p>{transcript.text}</p>
                <button className="transcript-add" type="button" disabled={answering} onClick={() => addToQuestion(transcript.text)}>
                  Add to question
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
      <section className="panel response-panel">
        <div className="response-body" ref={output} tabIndex={0} aria-label="Assistant response" aria-busy={answering}
          onScroll={({ currentTarget }) => {
            followOutput.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 65
          }}>
          {error && <ErrorNotice message={error} dismiss={() => setError('')} />}
          {response ? (
            <Suspense fallback={<Spinner />}><Answer text={response} /></Suspense>
          ) : answering ? (
            <div className="response-progress" role="status"><Spinner />Thinking...</div>
          ) : (
            <p className="response-placeholder">Assistant response</p>
          )}
        </div>
      </section>
      {audioSlot && createPortal(
        <AudioControls active={!settingsOpen} microphoneDevice={settings.microphoneDevice}
          systemAudioSupported={snapshot.systemAudioSupported}
          onTranscript={addTranscript} onError={audioError} />, audioSlot
      )}
    </main>
  )
}
