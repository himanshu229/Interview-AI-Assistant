import { useEffect, useRef, useState } from 'react'
import { Play, Square, Volume2 } from 'lucide-react'
import { maxSpeechLength } from '../../../shared/contract'
import { messageOf, useApp } from '../store'
import type { AudioHandlers } from './AudioControls'
import { DeviceSelect } from './DeviceSelect'

function* chunks(answer: string) {
  let text = answer.replace(/[`*_#]/g, '').trim()
  while (text.length > maxSpeechLength) {
    const boundary = text.lastIndexOf(' ', maxSpeechLength)
    const end = boundary > 0 ? boundary : maxSpeechLength
    yield text.slice(0, end)
    text = text.slice(end).trimStart()
  }
  if (text) yield text
}

async function playWave(audio: HTMLAudioElement, wave: ArrayBuffer, signal: AbortSignal) {
  const url = URL.createObjectURL(new Blob([wave], { type: 'audio/wav' }))
  try {
    audio.src = url
    await new Promise<void>((resolve, reject) => {
      signal.onabort = () => resolve()
      audio.onended = () => resolve()
      audio.onerror = () => reject(new Error('Could not play audio. Check your output device.'))
      audio.play().catch(reject)
    })
  } finally {
    signal.onabort = null
    audio.pause()
    audio.onended = null
    audio.onerror = null
    audio.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

export function Speaker({ answer, answering, onBusy, onError }: AudioHandlers & { answer: string; answering: boolean }) {
  const [device, setDevice] = useState('')
  const [volume, setVolume] = useState(0.8)
  const [playing, setPlaying] = useState(false)
  const playback = useRef<AbortController | null>(null)
  const output = useRef<HTMLAudioElement>(null)
  const report = useApp((state) => state.report)

  useEffect(() => () => {
    if (playback.current) {
      playback.current.abort()
      playback.current = null
      window.desktop.stopSpeech().catch(report)
      onBusy(false)
    }
  }, [onBusy, report])

  async function listen() {
    const audio = output.current
    if (!audio) return onError('An audio output device is required.')
    const controller = new AbortController()
    playback.current = controller
    const { signal } = controller
    setPlaying(true)
    onBusy(true)
    onError('')
    try {
      if ('setSinkId' in audio) await audio.setSinkId(device)
      audio.volume = volume
      for (const text of chunks(answer)) {
        if (signal.aborted) break
        const wave = await window.desktop.speak(text)
        if (signal.aborted) break
        await playWave(audio, wave, signal)
      }
    } catch (error) {
      if (!signal.aborted) onError(error instanceof DOMException
        ? 'Cannot use this output. Check your speakers or choose another device.' : messageOf(error))
    } finally {
      if (playback.current === controller) {
        playback.current = null
        setPlaying(false)
        onBusy(false)
      }
    }
  }

  function stop() {
    playback.current?.abort()
    window.desktop.stopSpeech().catch(report)
  }

  return (
    <section className="audio-panel" aria-label="Read aloud">
      <audio ref={output} />
      <DeviceSelect kind="audiooutput" device={device} onSelect={setDevice} disabled={playing} onError={onError} />
      <label className="volume">
        <Volume2 size={16} />
        <input type="range" min={0} max={1} step={0.05} aria-label="Playback volume"
          value={volume} onChange={(event) => {
            const level = Number(event.target.value)
            setVolume(level)
            if (output.current) output.current.volume = level
          }} />
        <span>{Math.round(volume * 100)}%</span>
      </label>
      <button className="secondary ml-auto" disabled={!answer || answering} onClick={playing ? stop : listen}>
        {playing ? <><Square size={12} fill="currentColor" />Stop playback</> : <><Play size={14} />Read aloud</>}
      </button>
    </section>
  )
}
