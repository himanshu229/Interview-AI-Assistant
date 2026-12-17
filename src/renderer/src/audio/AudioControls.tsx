import { useCallback, useEffect, useRef, useState } from 'react'
import { AudioLines, AudioLinesOff, Mic, MicOff } from 'lucide-react'
import type { AudioSource, AudioTranscript } from '../../../shared/contract'
import { messageOf } from '../store'
import { AudioCapture } from './AudioCapture'

interface AudioControlsProps {
  active: boolean
  microphoneDevice: string
  transcriptGeneration: number
  systemAudioSupported: boolean
  onTranscript: (transcript: AudioTranscript) => void
  onError: (message: string) => void
}

function systemAudioError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return 'System-audio capture was cancelled or permission was denied. Allow access in the OS privacy picker and try again.'
    }
    if (error.name === 'NotFoundError') return 'No supported system-audio source is available.'
    if (error.name === 'NotReadableError') return 'System audio is unavailable. Check OS permissions and try again.'
  }
  return messageOf(error)
}

export function AudioControls({
  active, microphoneDevice, transcriptGeneration, systemAudioSupported, onTranscript, onError
}: AudioControlsProps) {
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false)
  const [systemAudioStream, setSystemAudioStream] = useState<MediaStream | null>(null)
  const [microphoneRequesting, setMicrophoneRequesting] = useState(false)
  const [systemAudioRequesting, setSystemAudioRequesting] = useState(false)
  const activeRef = useRef(active)
  const mounted = useRef(true)
  const microphoneRequestingRef = useRef(false)
  const systemAudioStreamRef = useRef<MediaStream | null>(null)
  activeRef.current = active
  const systemEnabled = systemAudioStream !== null

  const captureError = useCallback((source: AudioSource, message: string) => {
    if (source === 'microphone') {
      setMicrophoneEnabled(false)
      void window.desktop.microphone(false).catch((error) => onError(messageOf(error)))
    } else {
      systemAudioStreamRef.current?.getTracks().forEach((track) => track.stop())
      systemAudioStreamRef.current = null
      setSystemAudioStream(null)
      void window.desktop.systemAudio(false).catch((error) => onError(messageOf(error)))
    }
    onError(message)
  }, [onError])

  const enableMicrophone = useCallback(async () => {
    if (!activeRef.current || microphoneRequestingRef.current) return
    microphoneRequestingRef.current = true
    setMicrophoneRequesting(true)
    onError('')
    try {
      const enabled = await window.desktop.microphone(true)
      if (enabled && activeRef.current) setMicrophoneEnabled(true)
      else if (enabled && mounted.current) await window.desktop.microphone(false)
    } catch (error) {
      if (activeRef.current) onError(messageOf(error))
    } finally {
      microphoneRequestingRef.current = false
      setMicrophoneRequesting(false)
    }
  }, [onError])

  async function toggleMicrophone() {
    if (microphoneEnabled) {
      setMicrophoneEnabled(false)
      await window.desktop.microphone(false).catch((error) => onError(messageOf(error)))
      return
    }
    await enableMicrophone()
  }

  async function toggleSystemAudio() {
    if (systemAudioStream) {
      systemAudioStreamRef.current?.getTracks().forEach((track) => track.stop())
      systemAudioStreamRef.current = null
      setSystemAudioStream(null)
      await window.desktop.systemAudio(false).catch((error) => onError(messageOf(error)))
      return
    }
    if (!activeRef.current || !systemAudioSupported || systemAudioRequesting) return
    setSystemAudioRequesting(true)
    onError('')
    let displayStream: MediaStream | null = null
    try {
      const authorized = await window.desktop.systemAudio(true)
      if (!authorized || !activeRef.current) {
        if (authorized && mounted.current) await window.desktop.systemAudio(false)
        return
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({
        audio: true,
        video: { width: 16, height: 16, frameRate: 1 }
      })
      displayStream = stream
      if (!activeRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        if (mounted.current) await window.desktop.systemAudio(false)
        return
      }
      const audioTracks = stream.getAudioTracks()
      stream.getVideoTracks().forEach((track) => track.stop())
      if (!audioTracks.some((track) => track.readyState === 'live')) {
        throw new Error('The selected desktop source did not provide system audio. Check OS permissions and try again.')
      }
      const audioStream = new MediaStream(audioTracks)
      systemAudioStreamRef.current = audioStream
      setSystemAudioStream(audioStream)
    } catch (error) {
      displayStream?.getTracks().forEach((track) => track.stop())
      if (mounted.current) {
        await window.desktop.systemAudio(false).catch((disableError) => onError(messageOf(disableError)))
      }
      if (activeRef.current) onError(systemAudioError(error))
    } finally {
      setSystemAudioRequesting(false)
    }
  }

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      activeRef.current = false
      systemAudioStreamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    if (active) {
      void enableMicrophone()
      return
    }
    setMicrophoneEnabled(false)
    systemAudioStreamRef.current?.getTracks().forEach((track) => track.stop())
    systemAudioStreamRef.current = null
    setSystemAudioStream(null)
    void window.desktop.microphone(false).catch((error) => onError(messageOf(error)))
    void window.desktop.systemAudio(false).catch((error) => onError(messageOf(error)))
  }, [active, enableMicrophone, onError])

  return (
    <>
      {active && microphoneEnabled && (
        <AudioCapture source="microphone" enabled deviceId={microphoneDevice}
          transcriptGeneration={transcriptGeneration} onTranscript={onTranscript} onError={captureError} />
      )}
      {active && systemAudioStream && (
        <AudioCapture source="system" enabled stream={systemAudioStream}
          transcriptGeneration={transcriptGeneration} onTranscript={onTranscript} onError={captureError} />
      )}
      <div className="audio-buttons" role="group" aria-label="Audio capture controls">
        <button type="button" className={`audio-toggle ${microphoneEnabled ? 'is-active' : ''}`}
          aria-label="Microphone" aria-busy={microphoneRequesting}
          aria-pressed={microphoneEnabled} disabled={!active || microphoneRequesting}
          onClick={() => void toggleMicrophone()}
          title={microphoneEnabled ? 'Turn microphone off' : 'Turn microphone on'}>
          {microphoneEnabled ? <Mic size={14} /> : <MicOff size={14} />}
        </button>
        <button type="button" className={`audio-toggle ${systemEnabled ? 'is-active' : ''}`}
          aria-label="System audio capture" aria-busy={systemAudioRequesting}
          aria-pressed={systemEnabled}
          disabled={!active || !systemAudioSupported || systemAudioRequesting}
          onClick={() => void toggleSystemAudio()}
          title={!systemAudioSupported ? 'System audio is not supported on this operating system'
            : systemEnabled ? 'Turn system audio capture off' : 'Turn system audio capture on'}>
          {systemEnabled ? <AudioLines size={14} /> : <AudioLinesOff size={14} />}
        </button>
      </div>
    </>
  )
}
