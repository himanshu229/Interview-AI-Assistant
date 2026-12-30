import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Trash2 } from 'lucide-react'
import { maxQuestionLength, shortcutActions } from '../../shared/contract'
import type { AudioTranscript, ShortcutAction, Snapshot, TranscriptionDelta } from '../../shared/contract'
import { AudioControls } from './audio/AudioControls'
import { matchesShortcut } from './keyboard'
import { answerLatency } from './latency'
import { messageOf, useApp } from './store'
import { buildTranscriptQuestion } from './transcript'
import { ErrorNotice, IconButton, Spinner } from './ui'

const loadAnswer = () => import('./Answer')
const Answer = lazy(loadAnswer)

function transcriptSource(source: AudioTranscript['source']) {
  return source === 'microphone' ? 'Microphone' : 'System Audio'
}

function upsertTranscript(
  transcripts: AudioTranscript[], incoming: AudioTranscript, appendDelta = false
) {
  const existing = transcripts.find((entry) => entry.id === incoming.id)
  if (existing?.isFinal) return transcripts
  // Final streamed text replaces a preview instead of being appended to it.
  const transcript = existing
    ? {
        ...existing, ...incoming, preview: incoming.preview === true,
        text: appendDelta && !existing.preview ? existing.text + incoming.text : incoming.text
      }
    : incoming
  return [...transcripts.filter((entry) => entry.id !== incoming.id), transcript]
    .toSorted((a, b) => a.timestamp - b.timestamp)
}

const normalizedSpeech = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// The microphone often hears the speakers, so the same phrase can arrive from both sources.
// A finished phrase that matches one from the other source a few seconds apart is dropped.
function isEcho(transcripts: readonly AudioTranscript[], incoming: AudioTranscript) {
  const text = normalizedSpeech(incoming.text)
  return !!text && transcripts.some((entry) => entry.isFinal && entry.source !== incoming.source &&
    Math.abs(entry.timestamp - incoming.timestamp) <= 8_000 && normalizedSpeech(entry.text) === text)
}

const TranscriptPanel = memo(function TranscriptPanel({ transcripts, settingsOpen, answering, emptyMessage, onAdd }: {
  transcripts: readonly AudioTranscript[]
  settingsOpen: boolean
  answering: boolean
  emptyMessage: string
  onAdd: (text: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = list.current
    if (!settingsOpen && panel) panel.scrollLeft = panel.scrollWidth
  }, [transcripts, settingsOpen])

  return (
    <section className="panel transcript-panel" aria-label="Interview transcript">
      {transcripts.length ? (
        <div className="transcript-list" ref={list} tabIndex={0} aria-label="Transcript entries">
          {/* One continuous line; clicking a finished phrase still adds it to the question. */}
          <p className="transcript-flow">
            {transcripts.map((transcript) => (
              <button type="button" key={transcript.id}
                className={`transcript-phrase transcript-${transcript.source}${transcript.isFinal ? '' : ' transcript-partial'}`}
                title={`${transcriptSource(transcript.source)} - add to question`}
                disabled={answering || !transcript.isFinal} onClick={() => onAdd(transcript.text)}>
                {transcript.text || '…'}
              </button>
            ))}
          </p>
        </div>
      ) : <p className="help">{emptyMessage}</p>}
    </section>
  )
})

export function Workspace({ snapshot, audioSlot, notesReader }: {
  snapshot: Snapshot
  audioSlot: HTMLDivElement | null
  notesReader: RefObject<HTMLDivElement | null>
}) {
  const settingsOpen = useApp((state) => state.settingsOpen)
  const { settings, openAI } = snapshot
  const [question, setQuestion] = useState('')
  const [response, setResponse] = useState('')
  const [transcripts, setTranscripts] = useState<AudioTranscript[]>([])
  const [transcriptGeneration, setTranscriptGeneration] = useState(0)
  const [requestKind, setRequestKind] = useState<'question' | 'screenshot' | null>(null)
  const answering = requestKind !== null
  const [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const output = useRef<HTMLDivElement>(null)
  const requestId = useRef('')
  const pendingRequestId = useRef('')
  const transcriptGenerationRef = useRef(0)
  const stream = useRef('')
  const frame = useRef<number | null>(null)
  const ready = openAI.status === 'connected' && openAI.models.includes(settings.model)
  const transcriptStatus = openAI.status === 'checking' ? 'Connecting to OpenAI...'
    : openAI.status !== 'connected' ? 'Connect to OpenAI in Settings to transcribe audio.'
      : openAI.speechModels.length ? 'Waiting for speech from an enabled audio source.'
        : 'No transcription model is available. Check your OpenAI project access.'

  useEffect(() => {
    // Load the Markdown renderer now so the first answer is not delayed by it.
    void loadAnswer()
    const unsubscribeAnswer = window.desktop.onDelta((delta) => {
      if (requestId.current !== delta.requestId) return
      answerLatency.delta(delta.requestId)
      stream.current += delta.text
      if (frame.current === null) {
        frame.current = requestAnimationFrame(() => {
          answerLatency.flush(requestId.current)
          setResponse(stream.current)
          frame.current = null
        })
      }
    })
    const unsubscribeTranscription = window.desktop.onTranscription((delta: TranscriptionDelta) => {
      if (delta.generation !== transcriptGenerationRef.current || !delta.text) return
      setTranscripts((previous) => upsertTranscript(previous, {
        id: delta.requestId,
        source: delta.source,
        timestamp: delta.timestamp,
        text: delta.text,
        generation: delta.generation,
        isFinal: false
      }, true))
    })
    return () => {
      unsubscribeAnswer()
      unsubscribeTranscription()
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    }
  }, [])

  useLayoutEffect(() => {
    answerLatency.rendered(requestId.current, !!output.current?.querySelector('.markdown')?.textContent)
  }, [response])

  useEffect(() => {
    if (!settingsOpen) input.current?.focus()
  }, [settingsOpen])

  // Typed questions and screenshots share one answer stream, so only one request runs at a time.
  const runRequest = useCallback(async (kind: 'question' | 'screenshot', perform: (id: string) => Promise<void>) => {
    setError('')
    const id = crypto.randomUUID()
    requestId.current = id
    pendingRequestId.current = id
    if (output.current) output.current.scrollTop = 0
    stream.current = ''
    setResponse('')
    setRequestKind(kind)
    answerLatency.start(id, kind)
    let outcome = 'ok'
    try {
      await perform(id)
    } catch (error) {
      outcome = 'error'
      if (pendingRequestId.current === id) setError(messageOf(error))
    } finally {
      answerLatency.finish(id, outcome)
      if (pendingRequestId.current === id) {
        pendingRequestId.current = ''
        setRequestKind(null)
      }
      if (requestId.current === id) {
        requestId.current = ''
        setResponse(stream.current)
      }
    }
  }, [])

  const submit = useCallback(async (questionToAsk: string, asked = questionToAsk) => {
    if (pendingRequestId.current || settingsOpen) return
    if (!questionToAsk.trim()) return setError('Type or dictate a question before submitting.')
    if (questionToAsk.length > maxQuestionLength) return setError(`Shorten your question to ${maxQuestionLength} characters.`)
    if (!ready) return setError('Connect to OpenAI and choose a model in Settings.')
    await runRequest('question', (id) => window.desktop.ask({ question: questionToAsk, asked, requestId: id }))
  }, [ready, runRequest, settingsOpen])

  // The main process captures on its global shortcut and hands over a one-time token for analysis.
  useEffect(() => window.desktop.onScreenshot((event) => {
    if (event.status === 'error') {
      setError(event.message)
      return
    }
    if (pendingRequestId.current) {
      setError('Wait for the current answer to finish before analyzing a screenshot.')
      return
    }
    void runRequest('screenshot', (id) => window.desktop.analyzeScreenshot({ token: event.token, requestId: id }))
  }), [runRequest])

  const addTranscript = useCallback((transcript: AudioTranscript) => {
    if (transcript.generation !== transcriptGenerationRef.current) return
    setTranscripts((previous) => isEcho(previous, transcript) || (transcript.isFinal && !transcript.text.trim())
      ? previous.filter((entry) => entry.id !== transcript.id)
      : upsertTranscript(previous, transcript))
  }, [])

  const audioError = useCallback((message: string) => setError(message), [])

  const clearTranscripts = useCallback(() => {
    transcriptGenerationRef.current += 1
    setTranscriptGeneration(transcriptGenerationRef.current)
    setTranscripts([])
    setError('')
  }, [])

  const clearResponse = useCallback(() => {
    requestId.current = ''
    stream.current = ''
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
    setResponse('')
  }, [])

  const addToQuestion = useCallback((text: string) => {
    const next = question.trim() ? `${question.trimEnd()}\n${text}` : text
    if (next.length > maxQuestionLength) {
      setError(`This transcript would exceed the ${maxQuestionLength}-character question limit.`)
      return
    }
    setQuestion(next)
    setError('')
    input.current?.focus()
  }, [question])

  useEffect(() => {
    if (settingsOpen) return
    function runShortcut(action: ShortcutAction) {
      if (action === 'scrollResponseUp' || action === 'scrollResponseDown') {
        const modal = document.querySelector('dialog:modal')
        const panel = modal ? notesReader.current : output.current
        if (!panel || (modal && !modal.contains(panel))) return
        panel.focus({ preventScroll: true })
        panel.scrollBy({ top: panel.clientHeight * (action === 'scrollResponseUp' ? -0.8 : 0.8) })
        return
      }
      if (document.querySelector('dialog:modal')) return
      switch (action) {
        case 'focusChat':
          input.current?.focus()
          return
        case 'clearTranscript':
          clearTranscripts()
          return
        case 'clearQuestion':
          setQuestion('')
          setError('')
          input.current?.focus()
          return
        case 'clearResponse':
          clearResponse()
          return
        case 'answerFromTranscript': {
          if (pendingRequestId.current) return
          const field = input.current
          const selectedText = field && field.selectionStart !== field.selectionEnd
            ? field.value.slice(field.selectionStart, field.selectionEnd).trim() : ''
          if (selectedText) {
            void submit(selectedText)
            return
          }
          const extracted = buildTranscriptQuestion(transcripts)
          if ('error' in extracted) {
            setError(extracted.error)
            return
          }
          void submit(extracted.question, extracted.asked)
        }
      }
    }
    // Keys pressed inside the window; registered system-wide shortcuts arrive through onShortcut instead.
    function handleShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return
      const target = event.target
      if (target instanceof Element && target.closest('[data-shortcut-capture]')) return
      if (matchesShortcut(event, 'mod+c')) {
        const selected = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
          ? target.selectionStart !== target.selectionEnd
          : Boolean(window.getSelection()?.toString())
        if (selected) return
      }
      const action = shortcutActions.find((candidate) => matchesShortcut(event, settings.shortcuts[candidate]))
      if (!action) return
      event.preventDefault()
      if (!event.repeat) runShortcut(action)
    }
    window.addEventListener('keydown', handleShortcut)
    const unsubscribeShortcut = window.desktop.onShortcut(runShortcut)
    return () => {
      window.removeEventListener('keydown', handleShortcut)
      unsubscribeShortcut()
    }
  }, [clearResponse, clearTranscripts, notesReader, settings.shortcuts, settingsOpen, submit, transcripts])

  return (
    <main className="workspace">
      <TranscriptPanel transcripts={transcripts} settingsOpen={settingsOpen}
        answering={answering} emptyMessage={transcriptStatus} onAdd={addToQuestion} />
      <div className="panel question-panel">
        <textarea aria-label="Your question" aria-keyshortcuts="Enter" ref={input} rows={1} readOnly={answering}
          maxLength={maxQuestionLength} placeholder="Type your question here..."
          value={question} onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey &&
                !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              if (!event.repeat) void submit(question)
            }
          }} />
        <IconButton title="Clear question" disabled={!question} onClick={() => {
          setQuestion('')
          input.current?.focus()
        }}><Trash2 size={15} /></IconButton>
      </div>
      <section className="panel response-panel">
        <div className="response-body" ref={output} tabIndex={0} aria-label="Assistant response" aria-busy={answering}>
          {error && <ErrorNotice message={error} dismiss={() => setError('')} />}
          {response && answering && (
            <div className="response-status" role="status">
              <Spinner />{requestKind === 'screenshot' ? 'Analyzing screenshot...' : 'Generating...'}
            </div>
          )}
          {response ? (
            <Suspense fallback={<Spinner />}><Answer text={response} streaming={answering} /></Suspense>
          ) : answering ? (
            <div className="response-progress" role="status">
              <Spinner />{requestKind === 'screenshot' ? 'Analyzing screenshot...' : 'Thinking...'}
            </div>
          ) : (
            <p className="response-placeholder">Assistant response</p>
          )}
        </div>
      </section>
      {audioSlot && createPortal(
        <AudioControls active={!settingsOpen} microphoneDevice={settings.microphoneDevice}
          transcriptGeneration={transcriptGeneration}
          systemAudioSupported={snapshot.systemAudioSupported}
          onTranscript={addTranscript} onError={audioError} />, audioSlot
      )}
    </main>
  )
}
