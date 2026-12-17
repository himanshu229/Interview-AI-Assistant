import { useEffect, useRef, useState } from 'react'
import { Circle, Square, X } from 'lucide-react'
import { messageOf, useApp } from '../store'
import { IconButton, Spinner } from '../ui'
import type { AudioHandlers } from './AudioControls'
import { DeviceSelect } from './DeviceSelect'

interface Recording {
  finish: (send: boolean) => void
  discard: () => void
}

function micError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return 'Microphone permission denied. Check your OS privacy settings.'
    if (error.name === 'NotReadableError') return 'This microphone is busy. Close other recording apps or select another input.'
  }
  return 'Cannot record from this microphone. Check the device and choose an available input.'
}

export function Microphone({ onTranscript, onError, onBusy }: AudioHandlers & { onTranscript: (text: string) => void }) {
  const [device, setDevice] = useState('')
  const [phase, setPhase] = useState<'idle' | 'opening' | 'recording' | 'processing'>('idle')
  const [clip, setClip] = useState<Blob | null>(null)
  const capture = useRef<Recording | null>(null)
  const meter = useRef<HTMLMeterElement>(null)
  const mounted = useRef(true)
  const report = useApp((state) => state.report)
  const busy = phase !== 'idle' || !!clip

  useEffect(() => { onBusy(busy) }, [busy, onBusy])
  useEffect(() => {
    mounted.current = true
    const stopWhenHidden = () => {
      if (document.hidden) capture.current?.finish(false)
    }
    document.addEventListener('visibilitychange', stopWhenHidden)
    return () => {
      mounted.current = false
      document.removeEventListener('visibilitychange', stopWhenHidden)
      capture.current?.discard()
      onBusy(false)
      window.desktop.microphone(false).catch(report)
    }
  }, [onBusy, report])

  async function transcribe(voice: Blob) {
    setPhase('processing')
    try {
      const audio = await voice.arrayBuffer()
      if (!mounted.current) return
      const text = await window.desktop.transcribe(audio)
      if (mounted.current) {
        onTranscript(text)
        setClip(null)
      }
    } catch (error) {
      if (mounted.current) {
        setClip(voice)
        onError(messageOf(error))
      }
    } finally {
      if (mounted.current) setPhase('idle')
    }
  }

  async function record() {
    setPhase('opening')
    onError('')
    let stream: MediaStream | undefined
    let context: AudioContext | undefined
    let recorder: MediaRecorder | undefined
    let frame = 0
    let limit = 0
    function stopInput() {
      stream?.getTracks().forEach((track) => {
        track.onended = null
        track.stop()
      })
      stream = undefined
    }
    function release() {
      capture.current = null
      window.clearTimeout(limit)
      cancelAnimationFrame(frame)
      if (recorder) {
        recorder.onstop = null
        recorder.onerror = null
        recorder.ondataavailable = null
        if (recorder.state !== 'inactive') recorder.stop()
      }
      stopInput()
      if (context && context.state !== 'closed') context.close().catch(report)
      if (meter.current) meter.current.value = 0
    }
    function failed(error: unknown) {
      release()
      if (mounted.current) {
        setPhase('idle')
        onError(micError(error))
      }
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { ...(device && { deviceId: { exact: device } }), echoCancellation: true },
        video: false
      })
      if (!mounted.current) return release()
      if (document.hidden) {
        release()
        setPhase('idle')
        return onError('Recording was cancelled because the window was hidden.')
      }
      context = new AudioContext()
      const analyser = context.createAnalyser()
      analyser.fftSize = 512
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      function tick() {
        analyser.getFloatTimeDomainData(samples)
        const energy = samples.reduce((sum, sample) => sum + sample * sample, 0)
        if (meter.current) meter.current.value = Math.min(1, Math.sqrt(energy / samples.length) * 5)
        frame = requestAnimationFrame(tick)
      }
      tick()
      const chunks: Blob[] = []
      recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 64_000 })
      recorder.ondataavailable = (event) => chunks.push(event.data)
      recorder.onerror = failed
      stream.getAudioTracks().forEach((track) => { track.onended = failed })
      function finish(send: boolean) {
        if (!recorder || recorder.state === 'inactive') return
        recorder.onstop = () => {
          release()
          const audio = new Blob(chunks, { type: 'audio/webm' })
          if (send) void transcribe(audio)
          else {
            setClip(audio)
            setPhase('idle')
          }
        }
        recorder.stop()
        stopInput()
      }
      capture.current = { finish, discard: release }
      recorder.start(1000)
      // At the limit, keep the clip in memory. Only an explicit click can upload it.
      limit = window.setTimeout(() => finish(false), 180_000)
      setPhase('recording')
    } catch (error) {
      failed(error)
    }
  }

  function discard() {
    capture.current?.discard()
    setClip(null)
    setPhase('idle')
    onError('')
  }

  return (
    <section className="audio-panel" aria-label="Dictation">
      <DeviceSelect kind="audioinput" device={device} onSelect={setDevice} disabled={busy} onError={onError} />
      <meter ref={meter} aria-label="Audio input level" min={0} max={1} />
      {phase === 'recording' ? (
        <>
          <span className="recording" role="status"><span className="status-dot" />Recording</span>
          <button className="secondary ml-auto" onClick={() => capture.current?.finish(true)}>
            <Square size={12} fill="currentColor" />Stop &amp; transcribe
          </button>
        </>
      ) : phase !== 'idle' ? (
        <span className="flex items-center gap-2" role="status"><Spinner />
          {phase === 'processing' ? 'Transcribing with OpenAI...' : 'Opening microphone...'}
        </span>
      ) : clip ? (
        <>
          <span className="hint">Recording stopped</span>
          <button className="secondary ml-auto" onClick={() => transcribe(clip)}>Transcribe clip</button>
        </>
      ) : (
        <>
          <span className="hint">Up to 3 min · Transcription uses OpenAI</span>
          <button className="secondary ml-auto" onClick={record}><Circle size={11} className="recording" fill="currentColor" />Record</button>
        </>
      )}
      {(phase === 'recording' || clip) && phase !== 'processing' && (
        <IconButton title="Discard recording" onClick={discard}><X size={16} /></IconButton>
      )}
    </section>
  )
}
