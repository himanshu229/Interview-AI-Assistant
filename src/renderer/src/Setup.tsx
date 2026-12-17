import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowRight, BriefcaseBusiness, Building2,
  LockKeyhole, SlidersHorizontal, UserRound
} from 'lucide-react'
import { initialConfig, maxInstructionsLength, maxJobDescriptionLength, responseLengths } from '../../shared/contract'
import type { SessionConfig } from '../../shared/contract'
import { messageOf } from './store'
import { ErrorNotice, Heading, Spinner } from './ui'

export function Setup({ savedConfig }: { savedConfig: SessionConfig | null }) {
  const [config, setConfig] = useState(savedConfig ?? initialConfig)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)

  async function start(event: FormEvent) {
    event.preventDefault()
    if (!config.company.trim() || !config.position.trim()) return setError('Enter a company name and position.')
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
          <div className="two-fields context-fields">
            <label className="instructions">
              <span>Custom instructions <span className="optional">Optional</span></span>
              <textarea rows={4} maxLength={maxInstructionsLength} value={config.instructions}
                placeholder="e.g. Explain trade-offs and give practical examples."
                onChange={(event) => setConfig({ ...config, instructions: event.target.value })} />
              <span className="char-count">{config.instructions.length} / {maxInstructionsLength}</span>
            </label>
            <label className="instructions">
              <span>Job description (JD) <span className="optional">Optional</span></span>
              <textarea rows={4} maxLength={maxJobDescriptionLength} value={config.jobDescription}
                placeholder="Paste the responsibilities and requirements for this role."
                onChange={(event) => setConfig({ ...config, jobDescription: event.target.value })} />
              <span className="char-count">{config.jobDescription.length} / {maxJobDescriptionLength}</span>
            </label>
          </div>
          <hr />
          <Heading icon={SlidersHorizontal}>Response length</Heading>
          <div className="format-grid" role="radiogroup" aria-label="Response length">
            {responseLengths.map((responseLength) => (
              <label className={`format-option ${config.responseLength === responseLength ? 'selected' : ''}`} key={responseLength}>
                <input type="radio" name="response-length" value={responseLength}
                  checked={config.responseLength === responseLength}
                  onChange={() => setConfig({ ...config, responseLength })} />
                {responseLength}
              </label>
            ))}
          </div>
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
