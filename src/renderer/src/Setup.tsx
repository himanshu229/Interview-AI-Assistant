import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowRight, BriefcaseBusiness, Building2,
  LockKeyhole, SlidersHorizontal, UserRound
} from 'lucide-react'
import { formats, initialConfig, maxInstructionsLength } from '../../shared/contract'
import type { SessionConfig } from '../../shared/contract'
import { messageOf } from './store'
import { CheckBox, ErrorNotice, Heading, Spinner } from './ui'

export function Setup({ savedConfig }: { savedConfig: SessionConfig | null }) {
  const [config, setConfig] = useState(savedConfig ?? initialConfig)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)

  async function start(event: FormEvent) {
    event.preventDefault()
    if (!config.company.trim() || !config.position.trim()) return setError('Enter a company name and position.')
    if (!config.formats.length) return setError('Select at least one response format.')
    setError('')
    setStarting(true)
    try {
      await window.desktop.startSession(config)
    } catch (error) {
      setError(messageOf(error))
      setStarting(false)
    }
  }

  return (
    <main className="page setup-page" aria-label="Interview details">
      <form className="setup-layout" onSubmit={start}>
        <div className="panel setup-form">
          <Heading icon={BriefcaseBusiness}>Interview details</Heading>
          <div className="two-fields">
            <label>Company name
              <span className="field-with-icon"><Building2 size={16} />
                <input required maxLength={120} placeholder="Microsoft" value={config.company}
                  onChange={(event) => setConfig({ ...config, company: event.target.value })} />
              </span>
            </label>
            <label>Position
              <span className="field-with-icon"><UserRound size={16} />
                <input required maxLength={120} placeholder="Senior Software Engineer" value={config.position}
                  onChange={(event) => setConfig({ ...config, position: event.target.value })} />
              </span>
            </label>
          </div>
          <label className="instructions">
            <span>Custom instructions <span className="optional">Optional</span></span>
            <textarea rows={4} maxLength={maxInstructionsLength} value={config.instructions}
              placeholder="e.g. Use real-world examples, explain trade-offs, and keep answers concise."
              onChange={(event) => setConfig({ ...config, instructions: event.target.value })} />
            <span className="char-count">{config.instructions.length} / {maxInstructionsLength}</span>
          </label>
          <hr />
          <div className="flex items-center justify-between gap-3">
            <Heading icon={SlidersHorizontal}>Response format</Heading>
            <span className="hint">Select one or more</span>
          </div>
          <div className="format-grid" role="group" aria-label="Response format">
            {formats.map((format) => {
              const selected = config.formats.includes(format)
              return (
                <label className={`format-option ${selected ? 'selected' : ''}`} key={format}>
                  <CheckBox checked={selected} onChange={() => setConfig({
                    ...config,
                    formats: selected ? config.formats.filter((option) => option !== format) : [...config.formats, format]
                  })} />
                  {format}
                </label>
              )
            })}
          </div>
          <label className="toggle-row">
            <span>Human and natural language<small>Keep answers clear, conversational, and free of jargon.</small></span>
            <CheckBox toggle checked={config.natural} onChange={() => setConfig({ ...config, natural: !config.natural })} />
          </label>
        </div>
        <ErrorNotice message={error} dismiss={() => setError('')} />
        <button className="primary start-button" disabled={starting}>
          {starting ? <Spinner /> : <>Start Session <ArrowRight size={19} /></>}
        </button>
        <div className="save-hint"><LockKeyhole size={13} />Preferences saved on this device</div>
      </form>
    </main>
  )
}
