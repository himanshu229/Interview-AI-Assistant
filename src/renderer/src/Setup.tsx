import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowRight, BriefcaseBusiness, Building2, UserRound
} from 'lucide-react'
import {
  initialConfig, maxInstructionsLength, maxJobDescriptionLength, responseLengths, styleDescriptions, styles
} from '../../shared/contract'
import type { SessionConfig, SessionSetup } from '../../shared/contract'
import { useApp } from './store'
import { ErrorNotice, Heading, Spinner } from './ui'
import { openSystemAudio, probeMicrophone, systemAudioError } from './audio/systemAudio'

export function Setup({ savedConfig, defaults, notes, starting, setStarting }: {
  savedConfig: SessionConfig | null
  defaults: Pick<SessionSetup, 'style' | 'natural'>
  notes: string
  starting: boolean
  setStarting: (starting: boolean) => void
}) {
  const [config, setConfig] = useState(savedConfig ?? initialConfig)
  const [style, setStyle] = useState(defaults.style)
  const [natural, setNatural] = useState(defaults.natural)
  const update = useApp((state) => state.update)
  const [error, setError] = useState('')

  async function start(event: FormEvent) {
    event.preventDefault()
    if (starting) return
    if (!config.company.trim() || !config.position.trim()) return setError('Enter a company name and position.')
    setError('')
    setStarting(true)
    try {
      // Ask for microphone, screen and system-audio access first; the session starts only if all work.
      await window.desktop.checkAccess()
      await probeMicrophone()
      const systemAudio = await openSystemAudio()
      systemAudio.getTracks().forEach((track) => track.stop())
      const settings = await window.desktop.startSession({ config, style, natural, notes })
      update({ settings })
    } catch (error) {
      setError(systemAudioError(error))
      // The start check may have reconnected or found a failure; keep Settings in sync with it.
      window.desktop.openAIStatus().then((openAI) => update({ openAI })).catch(() => undefined)
    } finally {
      setStarting(false)
    }
  }

  return (
    <main className="page setup-page" aria-label="Interview details">
      <form className="setup-layout" onSubmit={start}>
        <div className="panel setup-form">
          <Heading icon={BriefcaseBusiness}>Interview details</Heading>
          <div className="two-fields identity-fields">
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
          <fieldset className="answer-choice">
            <legend>Response style</legend>
            <div className="format-grid style-options">
              {styles.map((option) => (
                <label className={`format-option ${style === option ? 'selected' : ''}`} key={option}>
                  <input type="radio" name="response-style" value={option}
                    checked={style === option} onChange={() => setStyle(option)} />
                  <span>{option}<small>{styleDescriptions[option]}</small></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="two-fields answer-controls">
            <fieldset className="answer-choice">
              <legend>Response length</legend>
              <div className="format-grid">
                {responseLengths.map((responseLength) => (
                  <label className={`format-option ${config.responseLength === responseLength ? 'selected' : ''}`} key={responseLength}>
                    <input type="radio" name="response-length" value={responseLength}
                      checked={config.responseLength === responseLength}
                      onChange={() => setConfig({ ...config, responseLength })} />
                    {responseLength}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="answer-choice">
              <legend>Human and natural language</legend>
              <div className="format-grid language-options">
                {[false, true].map((enabled) => (
                  <label className={`format-option ${natural === enabled ? 'selected' : ''}`} key={String(enabled)}>
                    <input type="radio" name="natural-language" value={String(enabled)}
                      checked={natural === enabled} onChange={() => setNatural(enabled)} />
                    {enabled ? 'On' : 'Off'}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </div>
        <ErrorNotice message={error} dismiss={() => setError('')} />
        <button className="primary start-button" disabled={starting}>
          {starting ? <Spinner /> : <>Start Session <ArrowRight size={16} /></>}
        </button>
      </form>
    </main>
  )
}
