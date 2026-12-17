import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Check, Keyboard, KeyRound, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-react'
import { shortcutKeys, styles, supportsTemperature } from '../../shared/contract'
import type { OpenAIAction, Snapshot } from '../../shared/contract'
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

export function Settings({ snapshot }: { snapshot: Snapshot }) {
  const { update, showSettings } = useApp()
  const [draft, setDraft] = useState(snapshot.settings)
  const [busy, setBusy] = useState<OpenAIAction['action'] | 'save' | null>(null)
  const [error, setError] = useState('')
  const back = useRef<HTMLButtonElement>(null)
  const keyInput = useRef<HTMLInputElement>(null)
  const { openAI } = snapshot
  const selectedModel = openAI.status === 'connected' && openAI.models.includes(draft.model) ? draft.model : ''
  const canSample = supportsTemperature(selectedModel)
  const modifier = snapshot.isMac ? 'Cmd' : 'Ctrl'

  useEffect(() => { back.current?.focus() }, [])

  async function manageOpenAI(action: OpenAIAction) {
    if (busy) return
    setBusy(action.action)
    setError('')
    try {
      const connection = await window.desktop.manageOpenAI(action)
      update({ openAI: connection })
      if (connection.status === 'missing') setDraft((settings) => ({ ...settings, model: snapshot.settings.model }))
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

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (draft.focusKey === draft.pauseKey) return setError('Choose different keyboard shortcuts.')
    setBusy('save')
    try {
      const settings = await window.desktop.saveSettings({
        ...draft, model: openAI.status === 'connected' ? selectedModel : snapshot.settings.model
      })
      update({ settings })
      showSettings(false)
    } catch (error) {
      setError(messageOf(error))
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="page settings-page" onKeyDown={(event) => {
      if (event.key === 'Escape' && !busy) showSettings(false)
    }}>
      <form id="openai-key-form" onSubmit={connect} />
      <form onSubmit={save}>
        <div className="flex items-center justify-between gap-4 page-heading">
          <div className="flex items-center gap-3">
            <button type="button" ref={back} className="icon-button secondary" disabled={!!busy}
              title="Back without saving preferences" aria-label="Back" onClick={() => showSettings(false)}>
              <ArrowLeft size={18} />
            </button>
            <h1>Settings</h1>
          </div>
          <button className="primary" disabled={!!busy}>{busy === 'save' ? <Spinner /> : <Check size={17} />}Save changes</button>
        </div>
        <ErrorNotice message={error} dismiss={() => setError('')} />
        <div className="settings-grid">
          <div className="flex min-w-0 flex-col gap-5">
            <section className="panel settings-panel">
              <Heading icon={KeyRound}>OpenAI connection</Heading>
              {openAI.status === 'checking' && (
                <span role="status" className="flex items-center gap-2"><Spinner />Connecting to OpenAI...</span>
              )}
              {openAI.status === 'missing' && (
                <>
                  {openAI.legacyMacKey && <p className="help">Enter your key again to use Secure Enclave storage.</p>}
                  <label>OpenAI API key
                    <input form="openai-key-form" type="password" ref={keyInput}
                      required maxLength={512} autoComplete="off" spellCheck={false} disabled={!!busy}
                      placeholder="Paste your API key" />
                  </label>
                  <button form="openai-key-form" type="submit" className="secondary self-start"
                    disabled={!!busy} aria-live="polite">
                    {busy === 'connect' ? <><Spinner />Connecting...</> : 'Connect'}
                  </button>
                </>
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
                    onChange={(event) => setDraft({ ...draft, model: event.target.value })}>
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
            <section className="panel settings-panel">
              <Heading icon={SlidersHorizontal}>AI preferences</Heading>
              <div className="two-fields">
                <label>Default response style
                  <Choice current={draft.style} options={styles} change={(style) => setDraft({ ...draft, style })} />
                </label>
                <label>Max response tokens
                  <input type="number" min={64} max={16384} required value={draft.maxTokens || ''}
                    onChange={(event) => setDraft({ ...draft, maxTokens: Number(event.target.value) })} />
                </label>
              </div>
              <label>Temperature
                {canSample ? (
                  <span className="flex items-center gap-4">
                    <input type="range" min={0} max={2} step={0.1} value={draft.temperature}
                      onChange={(event) => setDraft({ ...draft, temperature: Number(event.target.value) })} />
                    <output>{draft.temperature.toFixed(1)}</output>
                  </span>
                ) : <small>{selectedModel ? 'This model uses its default sampling settings.' : 'Choose a supported model to adjust temperature.'}</small>}
              </label>
            </section>
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <section className="panel settings-panel shortcuts">
              <Heading icon={Keyboard}>Keyboard shortcuts</Heading>
              <div>Submit question <kbd>Enter</kbd></div>
              <div>Insert new line <kbd>Shift + Enter</kbd></div>
              {(['focusKey', 'pauseKey'] as const).map((key) => (
                <label key={key}>
                  {key === 'focusKey' ? 'Focus question' : 'Pause or resume'}
                  <span className="flex items-center gap-1.5">
                    <kbd>{modifier} + Shift</kbd>
                    <Choice options={shortcutKeys} current={draft[key]}
                      change={(letter) => setDraft({ ...draft, [key]: letter })} />
                  </span>
                </label>
              ))}
              <p className="help">Shortcuts work only in the session workspace while the app has focus.</p>
            </section>
            <section className="panel settings-panel">
              <Heading icon={ShieldCheck}>Window privacy</Heading>
              <label className="toggle-row">
                Limit window capture
                <CheckBox toggle checked={draft.protectWindow}
                  onChange={() => setDraft({ ...draft, protectWindow: !draft.protectWindow })} />
              </label>
              <p className="help">
                {snapshot.isMac
                  ? 'On macOS, apps using ScreenCaptureKit can still capture this window.'
                  : 'On Windows, capture behavior depends on the OS version and sharing app.'}
                {' '}For privacy, minimize the window or share a specific app. This setting does not guarantee exclusion.
              </p>
              <p className="help">Use assistance and recording only with permission. Questions and selected audio go to OpenAI.</p>
            </section>
          </div>
        </div>
      </form>
    </main>
  )
}
