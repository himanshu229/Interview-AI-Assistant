import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  AudioLines, CornerDownLeft, MessageSquareText, Send, Sparkles, Square, Trash2
} from 'lucide-react'
import { maxQuestionLength } from '../../shared/contract'
import type { Snapshot } from '../../shared/contract'
import { AudioControls } from './audio/AudioControls'
import { messageOf, useApp } from './store'
import { ErrorNotice, Heading, IconButton, Spinner } from './ui'

const Answer = lazy(() => import('./Answer'))

export function Workspace({ snapshot }: { snapshot: Snapshot }) {
  const settingsOpen = useApp((state) => state.settingsOpen)
  const { settings, openAI } = snapshot
  const [question, setQuestion] = useState('')
  const [response, setResponse] = useState('')
  const [answering, setAnswering] = useState(false)
  const [audioBusy, setAudioBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const output = useRef<HTMLDivElement>(null)
  const confirmation = useRef<HTMLDialogElement>(null)
  const followOutput = useRef(true)
  const requestId = useRef('')
  const stream = useRef('')
  const frame = useRef<number | null>(null)
  const ready = openAI.status === 'connected' && openAI.models.includes(settings.model)
  const canSubmit = !answering && !audioBusy && !settingsOpen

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

  async function endSession() {
    setError('')
    try {
      await window.desktop.endSession()
    } catch (error) {
      setError(messageOf(error))
    }
  }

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

  const appendTranscript = useCallback((text: string) => {
    setQuestion((previous) => previous.trim() ? `${previous.trimEnd()} ${text}` : text)
    setError('')
    input.current?.focus()
  }, [])

  return (
    <main className="workspace">
      {!ready && (
        <div className="session-banner">
          Set up OpenAI in Settings to ask questions.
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
          maxLength={maxQuestionLength} placeholder="Type your question here, or enable the microphone to dictate..."
          value={question} onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              if (!event.repeat) void submit()
            }
          }} />
      </section>
      <ErrorNotice message={error} dismiss={() => setError('')} />
      <section className="panel response-panel">
        <div className="response-head">
          <Heading icon={Sparkles}>Assistant response</Heading>
          {answering && <span className="streaming" role="status"><Spinner />{response ? 'Writing' : 'Thinking'}</span>}
          {ready && <span className="model-badge truncate" title={settings.model}>{settings.model}</span>}
        </div>
        <div className="response-body" ref={output} tabIndex={0} aria-label="Answer" aria-busy={answering}
          onScroll={({ currentTarget }) => {
            followOutput.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 65
          }}>
          {response ? (
            <Suspense fallback={<Spinner />}><Answer text={response} /></Suspense>
          ) : (
            <div className="response-empty">
              <div className="empty-icon">{answering ? <Spinner /> : <AudioLines size={25} />}</div>
              <h3>{answering ? 'Preparing your answer...' : 'Ready for your question'}</h3>
              <p>{answering ? 'Your answer will appear as it is written.' : 'Submit a question to see the answer and any code here.'}</p>
            </div>
          )}
        </div>
      </section>
      <footer className="panel toolbar">
        <AudioControls active={!settingsOpen} answer={response} answering={answering}
          onBusy={setAudioBusy} onTranscript={appendTranscript} onError={setError} />
        <button type="button" className="primary" onClick={submit} disabled={!canSubmit} title="Submit (Enter)">
          {answering ? <Spinner /> : <Send size={16} />}Submit <CornerDownLeft size={14} />
        </button>
        <div className="ml-auto flex items-center gap-2">
          <button className="danger" title="End session" onClick={() => confirmation.current?.showModal()}>
            <Square size={13} fill="currentColor" />End session
          </button>
        </div>
      </footer>
      <dialog ref={confirmation} className="panel end-dialog" aria-labelledby="end-heading">
        <h2 id="end-heading">End this session?</h2>
        <p>Questions and answers will be cleared. Your session preferences will be kept.</p>
        <div className="flex justify-end gap-3">
          <button className="secondary" onClick={() => confirmation.current?.close()}>Cancel</button>
          <button className="danger" onClick={() => {
            confirmation.current?.close()
            void endSession()
          }}>End session</button>
        </div>
      </dialog>
    </main>
  )
}
