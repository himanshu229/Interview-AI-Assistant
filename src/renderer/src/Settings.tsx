import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { AudioLines, Keyboard, KeyRound, SlidersHorizontal, Trash2 } from 'lucide-react'
import { minWindowOpacity, shortcutActions } from '../../shared/contract'
import type { OpenAIAction, Settings as AppSettings, ShortcutAction, Snapshot } from '../../shared/contract'
import { messageOf, useApp } from './store'
import { CheckBox, ErrorNotice, Heading, Select, Spinner } from './ui'
import { DeviceSelect } from './audio/DeviceSelect'
import { captureShortcut, formatShortcut } from './keyboard'

const shortcutLabels: Record<ShortcutAction, string> = {
  answerFromTranscript: 'Answer from transcript',
  clearTranscript: 'Clear transcript',
  clearQuestion: 'Clear question',
  focusChat: 'Focus question field',
  clearResponse: 'Clear response'
}

export function Settings({ snapshot }: { snapshot: Snapshot }) {
  const { update, showSettings } = useApp()
  const [draft, setDraft] = useState(snapshot.settings)
  const [busy, setBusy] = useState<OpenAIAction['action'] | null>(null)
  const [error, setError] = useState('')
  const [recordingShortcut, setRecordingShortcut] = useState<ShortcutAction | null>(null)
  const latest = useRef(snapshot.settings)
  const committed = useRef(snapshot.settings)
  const pendingSave = useRef<Promise<boolean> | null>(null)
  const page = useRef<HTMLElement>(null)
  const keyInput = useRef<HTMLInputElement>(null)
  const { openAI } = snapshot
  const selectedModel = openAI.status === 'connected' && openAI.models.includes(draft.model) ? draft.model : ''
  const speechModels = openAI.status === 'connected' ? openAI.speechModels : []
  const selectedSpeechModel = speechModels.includes(draft.speechModel) ? draft.speechModel : speechModels[0] ?? ''

  useEffect(() => { page.current?.focus() }, [])

  async function savePending() {
    try {
      do {
        const next = latest.current
        const settings = await window.desktop.saveSettings(next)
        committed.current = next
        update({ settings })
      } while (latest.current !== committed.current)
      return true
    } catch (error) {
      latest.current = committed.current
      setDraft(committed.current)
      setError(`Settings were not saved. ${messageOf(error)}`)
      return false
    }
  }

  function changeSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    if (latest.current[key] === value) return
    const next = { ...latest.current, [key]: value }
    setError('')
    latest.current = next
    setDraft(next)
    if (pendingSave.current) return
    useApp.setState({ settingsSaving: true })
    pendingSave.current = savePending().finally(() => {
      pendingSave.current = null
      useApp.setState({ settingsSaving: false })
    })
  }

  async function goBack() {
    if (busy) return
    if (pendingSave.current && !await pendingSave.current) return
    await showSettings(false)
  }

  async function manageOpenAI(action: OpenAIAction) {
    if (busy) return
    setBusy(action.action)
    useApp.setState({ openAIBusy: true })
    setError('')
    try {
      const connection = await window.desktop.manageOpenAI(action)
      update({ openAI: connection })
    } catch (error) {
      setError(messageOf(error))
    } finally {
      setBusy(null)
      useApp.setState({ openAIBusy: false })
    }
  }

  function connect(event: FormEvent) {
    event.preventDefault()
    const field = keyInput.current
    if (busy || !field) return
    const key = field.value
    field.value = ''
    void manageOpenAI({ action: 'connect', key })
  }

  function recordShortcut(event: ReactKeyboardEvent<HTMLButtonElement>, action: ShortcutAction) {
    if (recordingShortcut !== action) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      setRecordingShortcut(null)
      setError('')
      return
    }
    const shortcut = captureShortcut(event.nativeEvent)
    if (!shortcut) {
      setError('Use Ctrl/Cmd plus a letter, Enter, or Delete to record a shortcut.')
      return
    }
    if (shortcut === 'mod+shift+h') {
      setError('Ctrl/Cmd+Shift+H is reserved for hiding or showing the app.')
      return
    }
    const conflict = Object.entries(latest.current.shortcuts)
      .find(([otherAction, value]) => otherAction !== action && value === shortcut)
    if (conflict) {
      setError(`That shortcut is already assigned to ${shortcutLabels[conflict[0] as ShortcutAction]}.`)
      return
    }
    setError('')
    changeSetting('shortcuts', { ...latest.current.shortcuts, [action]: shortcut })
    setRecordingShortcut(null)
  }

  return (
    <main className="page settings-page" aria-label="Settings" ref={page} tabIndex={-1} onKeyDown={(event) => {
      if (event.key === 'Escape') void goBack()
    }}>
      <ErrorNotice message={error} dismiss={() => setError('')} />
      <div className="settings-grid">
        <section className="panel settings-panel">
          <Heading icon={SlidersHorizontal}>Settings</Heading>
          <label>Screen opacity
            <span className="flex items-center gap-4">
              <input type="range" min={minWindowOpacity} max={100} value={draft.windowOpacity}
                aria-valuetext={`${draft.windowOpacity}%`}
                onChange={(event) => changeSetting('windowOpacity', event.target.valueAsNumber)} />
              <output>{draft.windowOpacity}%</output>
            </span>
          </label>
          <label className="toggle-row">
            <span>Invisible<small>Not guaranteed during screen sharing.</small></span>
            <CheckBox toggle checked={draft.protectWindow}
              onChange={() => changeSetting('protectWindow', !latest.current.protectWindow)} />
          </label>
        </section>
        <section className="panel settings-panel">
          <Heading icon={AudioLines}>Audio capture</Heading>
          <label>Microphone device
            <DeviceSelect device={draft.microphoneDevice}
              onSelect={(device) => changeSetting('microphoneDevice', device)}
              onError={setError} disabled={!!busy} />
          </label>
          {draft.microphoneDevice && (
            <p className="help">If this saved device is unavailable, choose another microphone or Default microphone.</p>
          )}
          <label>System audio source
            <Select value={draft.systemAudioSource} disabled={!snapshot.systemAudioSupported}
              onChange={(event) => changeSetting('systemAudioSource', event.target.value)}>
              <option value="default">Default system audio output</option>
            </Select>
          </label>
          <p className="help">
            {snapshot.systemAudioSupported
              ? 'System audio is captured only after you turn it on in a session and approve the OS prompt.'
              : 'System-audio capture is not supported on this operating system.'}
          </p>
          {openAI.status === 'connected' && (
            <label>Transcription model
              <Select value={selectedSpeechModel} disabled={!speechModels.length || !!busy}
                onChange={(event) => changeSetting('speechModel', event.target.value)}>
                {!speechModels.length && <option value="">No transcription model available</option>}
                {speechModels.map((model) => <option key={model} value={model}>{model}</option>)}
              </Select>
            </label>
          )}
        </section>
        <section className="panel settings-panel shortcuts">
          <Heading icon={Keyboard}>Keyboard shortcuts</Heading>
          {shortcutActions.map((shortcutAction) => {
            const label = shortcutLabels[shortcutAction]
            const recording = recordingShortcut === shortcutAction
            return (
              <div className="shortcut-row" key={shortcutAction}>
                <span>{label}</span>
                <button type="button" className="shortcut-record" aria-pressed={recording}
                  aria-label={`${label}: ${recording ? 'press a shortcut' : formatShortcut(draft.shortcuts[shortcutAction])}`}
                  data-shortcut-capture
                  onClick={() => {
                    setError('')
                    setRecordingShortcut(recording ? null : shortcutAction)
                  }}
                  onKeyDown={(event) => recordShortcut(event, shortcutAction)}>
                  {recording ? 'Press shortcut...' : formatShortcut(draft.shortcuts[shortcutAction])}
                </button>
              </div>
            )
          })}
          <div className="shortcut-row">Hide or show app <kbd>Ctrl/Cmd+Shift+H</kbd></div>
          <p className="help">Hide/show is a system shortcut when available. Other shortcuts apply only while this app is focused. Ctrl/Cmd+C copies selected text. Enter submits typed questions; Shift+Enter adds a line.</p>
        </section>
        <section className="panel settings-panel">
          <Heading icon={KeyRound}>OpenAI connection</Heading>
          {openAI.status === 'checking' && (
            <span role="status" className="flex items-center gap-2"><Spinner />Connecting to OpenAI...</span>
          )}
          {openAI.status === 'missing' && (
            <form className="flex flex-col gap-3" onSubmit={connect}>
              {openAI.legacyMacKey && <p className="help">Enter your key again to use Secure Enclave storage.</p>}
              <label>OpenAI API key
                <input type="password" ref={keyInput}
                  required maxLength={512} autoComplete="off" spellCheck={false} disabled={!!busy}
                  placeholder="Paste your API key" />
              </label>
              <button type="submit" className="secondary self-start" disabled={!!busy} aria-live="polite">
                {busy === 'connect' ? <><Spinner />Connecting...</> : 'Connect'}
              </button>
            </form>
          )}
          {openAI.status === 'failed' && (
            <>
              <ErrorNotice message={openAI.message} />
              <button type="button" className="secondary self-start" disabled={!!busy}
                onClick={() => manageOpenAI({ action: 'reconnect' })}>
                {busy === 'reconnect' ? <><Spinner />Reconnecting...</> : 'Retry connection'}
              </button>
            </>
          )}
          {openAI.status === 'connected' && (
            <label>OpenAI model
              <Select value={selectedModel} disabled={!!busy}
                onChange={(event) => changeSetting('model', event.target.value)}>
                <option value="" disabled>Choose a model</option>
                {openAI.models.map((model) => <option key={model}>{model}</option>)}
              </Select>
            </label>
          )}
          {(openAI.status === 'connected' || openAI.status === 'failed') && (
            <button type="button" className="secondary self-start" disabled={!!busy}
              onClick={() => manageOpenAI({ action: 'delete' })}>
              <Trash2 size={16} />Delete key
            </button>
          )}
        </section>
      </div>
    </main>
  )
}
