import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Volume2, VolumeX } from 'lucide-react'
import { messageOf, useApp } from '../store'
import { Spinner } from '../ui'
import { Microphone } from './Microphone'
import { Speaker } from './Speaker'

export interface AudioHandlers {
  onBusy: (busy: boolean) => void
  onError: (message: string) => void
}

interface AudioProps extends AudioHandlers {
  active: boolean
  answer: string
  answering: boolean
  onTranscript: (text: string) => void
}

export function AudioControls({ active, answer, answering, onBusy, onError, onTranscript }: AudioProps) {
  const [mode, setMode] = useState<'mic' | 'speaker' | null>(null)
  const [requesting, setRequesting] = useState(false)
  const available = useRef(active)
  const report = useApp((state) => state.report)

  useEffect(() => {
    available.current = active
    if (!active) setMode(null)
    return () => { available.current = false }
  }, [active])

  async function toggleMic() {
    setMode(null)
    if (mode === 'mic') return
    setRequesting(true)
    onError('')
    try {
      if (await window.desktop.microphone(true)) {
        if (available.current) setMode('mic')
        else await window.desktop.microphone(false)
      }
    } catch (error) {
      if (available.current) onError(messageOf(error))
      else report(error)
    } finally {
      setRequesting(false)
    }
  }

  return (
    <>
      {active && mode === 'mic' && (
        <Microphone onBusy={onBusy} onError={onError} onTranscript={onTranscript} />
      )}
      {active && mode === 'speaker' && (
        <Speaker onBusy={onBusy} onError={onError} answer={answer} answering={answering} />
      )}
      <div className="audio-buttons">
        <button className="secondary" aria-pressed={mode === 'mic'} onClick={toggleMic}
          disabled={!active || requesting || answering}
          title={mode === 'mic' ? 'Disable microphone and discard any recording' : 'Enable microphone'}>
          {requesting ? <Spinner /> : mode === 'mic' ? <Mic size={16} /> : <MicOff size={16} />}Mic
        </button>
        <button className="secondary" aria-pressed={mode === 'speaker'} disabled={!active || requesting}
          onClick={() => setMode(mode === 'speaker' ? null : 'speaker')}
          title={mode === 'speaker' ? 'Disable speaker' : 'Enable speaker'}>
          {mode === 'speaker' ? <Volume2 size={16} /> : <VolumeX size={16} />}Speaker
        </button>
      </div>
    </>
  )
}
