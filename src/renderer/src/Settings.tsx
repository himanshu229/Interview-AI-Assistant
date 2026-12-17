import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Keyboard, KeyRound, SlidersHorizontal, Trash2 } from 'lucide-react'
import { minWindowOpacity, shortcutKeys } from '../../shared/contract'
import type { OpenAIAction, Settings as AppSettings, Snapshot } from '../../shared/contract'
import { messageOf, useApp } from './store'
import { CheckBox, ErrorNotice, Heading, Select, Spinner } from './ui'

function Choice<T extends string>({ options, current, change }: {
  options: readonly T[]; current: T; change: (option: T) => void
}) {
  return (
    <Select value={current} onChange={(event) => {
      const option = options[event.target.selectedIndex]
      if (option !== undefined) change(option)
    }}>
      {options.map((option) => <option key={option}>{option}</option>)}
    </Select>
  )
}

function NumberPreference({ value, min, max, onChange, onInvalid }: {
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  onInvalid: (message: string) => void
}) {
  const [uncommitted, setUncommitted] = useState<string | null>(null)
  return (
    <input type="number" min={min} max={max} step={1} required
      value={uncommitted ?? value} aria-invalid={uncommitted !== null}
      onChange={({ currentTarget: field }) => {
        if (!field.validity.valid) {
          setUncommitted(field.value)
          return
        }
        setUncommitted(null)
        onChange(field.valueAsNumber)
      }}
      onBlur={({ currentTarget: field }) => {
        if (!field.validity.valid) onInvalid(field.validationMessage)
        setUncommitted(null)
      }} />
  )
}

export function Settings({ snapshot }: { snapshot: Snapshot }) {
  const { update, showSettings } = useApp()
  const [draft, setDraft] = useState(snapshot.settings)
  const [busy, setBusy] = useState<OpenAIAction['action'] | null>(null)
  const [error, setError] = useState('')
  const latest = useRef(snapshot.settings)
  const committed = useRef(snapshot.settings)
  const pendingSave = useRef<Promise<boolean> | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  const keyInput = useRef<HTMLInputElement>(null)
  const { openAI } = snapshot
  const selectedModel = openAI.status === 'connected' && openAI.models.includes(draft.model) ? draft.model : ''
  const modifier = snapshot.isMac ? 'Cmd' : 'Ctrl'

  useEffect(() => { back.current?.focus() }, [])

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
    if (next.focusKey === next.pauseKey) {
      setError('Choose different keyboard shortcuts.')
      return
    }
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
    setError('')
    try {
      const connection = await window.desktop.manageOpenAI(action)
      update({ openAI: connection })
    } catch (error) {
      setError(messageOf(error))
    } finally {
      setBusy(null)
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

  return (
    <main className="page settings-page" aria-label="Settings" onKeyDown={(event) => {
      if (event.key === 'Escape') void goBack()
    }}>
      <div className="page-heading">
        <button type="button" ref={back} className="icon-button secondary" disabled={!!busy}
          title="Back" aria-label="Back" onClick={goBack}>
          <ArrowLeft size={18} />
        </button>
      </div>
      <ErrorNotice message={error} dismiss={() => setError('')} />
      <div className="settings-grid">
        <section className="panel settings-panel">
          <Heading icon={SlidersHorizontal}>Settings</Heading>
          <div className="two-fields">
            <label>Max response tokens
              <NumberPreference min={64} max={16384} value={draft.maxTokens}
                onChange={(tokens) => changeSetting('maxTokens', tokens)} onInvalid={setError} />
            </label>
            <label>Screen opacity
              <span className="flex items-center gap-4">
                <input type="range" min={minWindowOpacity} max={100} value={draft.windowOpacity}
                  aria-valuetext={`${draft.windowOpacity}%`}
                  onChange={(event) => changeSetting('windowOpacity', event.target.valueAsNumber)} />
                <output>{draft.windowOpacity}%</output>
              </span>
            </label>
          </div>
          <label className="toggle-row">
            <span>Invisible<small>Not guaranteed during screen sharing.</small></span>
            <CheckBox toggle checked={draft.protectWindow}
              onChange={() => changeSetting('protectWindow', !latest.current.protectWindow)} />
          </label>
        </section>
        <section className="panel settings-panel shortcuts">
          <Heading icon={Keyboard}>Keyboard shortcuts</Heading>
          <div>Submit question <kbd>Enter</kbd></div>
          <div>Insert new line <kbd>Shift + Enter</kbd></div>
          {(['focusKey', 'pauseKey'] as const).map((key) => (
            <label key={key}>
              {key === 'focusKey' ? 'Focus question' : 'Pause or resume'}
              <span className="flex items-center gap-1.5">
                <kbd>{modifier} + Shift</kbd>
                <Choice options={shortcutKeys} current={draft[key]} change={(letter) => changeSetting(key, letter)} />
              </span>
            </label>
          ))}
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
