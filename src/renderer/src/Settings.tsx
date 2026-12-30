import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { AudioLines, Keyboard, KeyRound, SlidersHorizontal, Trash2 } from 'lucide-react'
import { hideShortcut, minWindowOpacity, screenshotActions, shortcutActions, shortcutsOverlap } from '../../shared/contract'
import type {
  OpenAIAction, ReasoningPreference, ScreenshotAction, Settings as AppSettings, ShortcutAction, Snapshot
} from '../../shared/contract'
import { messageOf, useApp } from './store'
import { CheckBox, ErrorNotice, Heading, Select, Spinner } from './ui'
import { DeviceSelect } from './audio/DeviceSelect'
import { captureGlobalShortcut, captureShortcut, deleteKeyLabel, formatShortcut } from './keyboard'

const reasoningLabels: Record<ReasoningPreference, string> = {
  auto: 'Auto (fastest, a little more for design and code)',
  fastest: 'Fastest',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  default: 'Model default'
}

const shortcutLabels: Record<ShortcutAction, string> = {
  answerFromTranscript: 'Answer from transcript',
  clearTranscript: 'Clear transcript',
  clearQuestion: 'Clear question',
  focusChat: 'Focus question field',
  clearResponse: 'Clear response',
  scrollResponseUp: 'Scroll response / notes up',
  scrollResponseDown: 'Scroll response / notes down',
  enableInvisible: 'Turn Invisible on'
}

const screenshotLabels: Record<ScreenshotAction, string> = {
  fullScreen: 'Analyze full screen',
  selectArea: 'Analyze selected area'
}

function ShortcutButton({ label, shortcut, recording, unavailable = false, onToggle, onRecord }: {
  label: string
  shortcut: string
  recording: boolean
  unavailable?: boolean
  onToggle: () => void
  onRecord: (event: ReactKeyboardEvent<HTMLButtonElement>) => void
}) {
  const shown = recording ? 'Press shortcut...' : formatShortcut(shortcut)
  return (
    <div className="shortcut-row">
      <span>{label}{unavailable && <small> Unavailable. Used by another app or the system.</small>}</span>
      <button type="button" className="shortcut-record" aria-pressed={recording}
        aria-label={`${label}: ${recording ? 'press a shortcut' : formatShortcut(shortcut)}`}
        data-shortcut-capture onClick={onToggle} onKeyDown={onRecord}>
        {shown}
      </button>
    </div>
  )
}

export function Settings({ snapshot }: { snapshot: Snapshot }) {
  const { update, showSettings } = useApp()
  const [draft, setDraft] = useState(snapshot.settings)
  const [busy, setBusy] = useState<OpenAIAction['action'] | null>(null)
  const [error, setError] = useState('')
  const [recordingShortcut, setRecordingShortcut] = useState<ShortcutAction | ScreenshotAction | null>(null)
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
        const saved = await window.desktop.saveSettings(next)
        committed.current = next
        update(saved)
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

  // Keeps the switch and any save in progress in step when the shortcut turns Invisible on.
  useEffect(() => window.desktop.onSettings(({ protectWindow }) => {
    if (protectWindow) changeSetting('protectWindow', true)
  }), [])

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
    const shortcut = captureShortcut(event.nativeEvent, action)
    if (!shortcut) {
      if (!['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) {
        setError(action === 'clearTranscript'
          ? `Use Ctrl/Cmd+${deleteKeyLabel} or add Shift or Alt with a letter, Enter, ${deleteKeyLabel}, Up, or Down.`
          : action === 'answerFromTranscript'
            ? `Use Ctrl/Cmd+Enter or add Shift or Alt with a letter, Enter, ${deleteKeyLabel}, Up, or Down.`
            : `Use ${action === 'enableInvisible' ? 'Ctrl/Cmd+I or ' : ''}Ctrl/Cmd with Shift or Alt plus a letter, Enter, ${deleteKeyLabel}, Up, or Down.`)
      }
      return
    }
    if (shortcutsOverlap(shortcut, hideShortcut)) {
      setError('Ctrl/Cmd+Shift+H is reserved for hiding or showing the app.')
      return
    }
    const conflict = shortcutConflict(shortcut, action)
    if (conflict) {
      setError(`That shortcut is already assigned to ${conflict}.`)
      return
    }
    setError('')
    changeSetting('shortcuts', { ...latest.current.shortcuts, [action]: shortcut })
    setRecordingShortcut(null)
  }

  // Returns the label of any other action whose shortcut would fire for the same keys.
  function shortcutConflict(shortcut: string, action: ShortcutAction | ScreenshotAction) {
    const { shortcuts, screenshotShortcuts } = latest.current
    const local = shortcutActions.find((other) => other !== action && shortcutsOverlap(shortcut, shortcuts[other]))
    if (local) return shortcutLabels[local]
    const screenshot = screenshotActions.find((other) => other !== action &&
      shortcutsOverlap(shortcut, screenshotShortcuts[other]))
    return screenshot ? screenshotLabels[screenshot] : ''
  }

  function recordScreenshotShortcut(event: ReactKeyboardEvent<HTMLButtonElement>, action: ScreenshotAction) {
    if (recordingShortcut !== action) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      setRecordingShortcut(null)
      setError('')
      return
    }
    const shortcut = captureGlobalShortcut(event.nativeEvent)
    if (!shortcut) {
      if (!['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) {
        setError('Use Ctrl or Cmd with /, or with Shift or Alt and a letter.')
      }
      return
    }
    if (shortcutsOverlap(shortcut, hideShortcut)) {
      setError('Ctrl/Cmd+Shift+H is reserved for hiding or showing the app.')
      return
    }
    const conflict = shortcutConflict(shortcut, action)
    if (conflict) {
      setError(`That shortcut is already assigned to ${conflict}.`)
      return
    }
    setError('')
    changeSetting('screenshotShortcuts', { ...latest.current.screenshotShortcuts, [action]: shortcut })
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
        <section className="panel settings-panel shortcuts">
          <Heading icon={Keyboard}>Keyboard shortcuts</Heading>
          <div className="shortcut-row">Submit question <kbd>Enter</kbd></div>
          {shortcutActions.map((shortcutAction) => (
            <ShortcutButton key={shortcutAction} label={shortcutLabels[shortcutAction]}
              shortcut={draft.shortcuts[shortcutAction]} recording={recordingShortcut === shortcutAction}
              unavailable={snapshot.unavailableShortcuts.includes(shortcutAction)}
              onToggle={() => {
                setError('')
                setRecordingShortcut(recordingShortcut === shortcutAction ? null : shortcutAction)
              }}
              onRecord={(event) => recordShortcut(event, shortcutAction)} />
          ))}
          {screenshotActions.map((screenshotAction) => (
            <ShortcutButton key={screenshotAction} label={screenshotLabels[screenshotAction]}
              shortcut={draft.screenshotShortcuts[screenshotAction]}
              recording={recordingShortcut === screenshotAction}
              unavailable={snapshot.unavailableShortcuts.includes(screenshotAction)}
              onToggle={() => {
                setError('')
                setRecordingShortcut(recordingShortcut === screenshotAction ? null : screenshotAction)
              }}
              onRecord={(event) => recordScreenshotShortcut(event, screenshotAction)} />
          ))}
          <div className="shortcut-row">Hide or show app <kbd>Ctrl/Cmd+Shift+H</kbd></div>
          <div className="shortcut-row">Move window <kbd>Ctrl/Cmd+Arrow keys</kbd></div>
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
          {!snapshot.systemAudioSupported && (
            <p className="help">System-audio capture is not supported on this operating system, so sessions cannot start.</p>
          )}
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
          {openAI.status === 'connected' && (
            <label>Reasoning effort
              <Select value={draft.reasoningEffort} disabled={!!busy}
                onChange={(event) => changeSetting('reasoningEffort', event.target.value as ReasoningPreference)}>
                {Object.entries(reasoningLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
              <small>Applies to GPT-5 and o-series models. Lower effort starts answers sooner; higher effort thinks longer first.</small>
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
