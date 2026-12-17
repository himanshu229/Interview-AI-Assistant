import { useEffect, useRef } from 'react'
import type { AudioSource, AudioTranscript } from '../../../shared/contract'
import { messageOf } from '../store'

interface AudioCaptureProps {
  source: AudioSource
  enabled: boolean
  deviceId?: string
  stream?: MediaStream | null
  transcriptGeneration: number
  onTranscript: (transcript: AudioTranscript) => void
  onError: (source: AudioSource, message: string) => void
}

function captureMessage(error: unknown, source: AudioSource) {
  const label = source === 'microphone' ? 'Microphone' : 'System audio'
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return `${label} permission was denied. Allow access in the OS privacy settings and try again.`
    }
    if (error.name === 'NotFoundError') return `No ${label.toLowerCase()} source is available.`
    if (error.name === 'NotReadableError') return `${label} is unavailable or in use by another application.`
    if (error.name === 'AbortError') return `${label} capture was interrupted.`
  }
  return messageOf(error)
}

function recorderOptions(): MediaRecorderOptions | undefined {
  const mimeType = ['audio/webm;codecs=opus', 'audio/webm']
    .find((candidate) => MediaRecorder.isTypeSupported(candidate))
  if (!mimeType) throw new Error('This system cannot encode audio in the format required for transcription.')
  return { mimeType, audioBitsPerSecond: 64_000 }
}

export function AudioCapture({
  source, enabled, deviceId = '', stream: suppliedStream, transcriptGeneration, onTranscript, onError
}: AudioCaptureProps) {
  const generation = useRef(transcriptGeneration)
  generation.current = transcriptGeneration

  useEffect(() => {
    if (!enabled) return
    let stream = suppliedStream ?? null
    let recorder: MediaRecorder | null = null
    let segmentTimer = 0
    let stopped = false
    let mounted = true
    let segmentStartedAt = 0
    let segmentGeneration = generation.current
    let queuedTranscriptions = 0
    let transcriptionQueue = Promise.resolve()

    function stopCapture() {
      stopped = true
      window.clearTimeout(segmentTimer)
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      stream?.getTracks().forEach((track) => {
        track.onended = null
        track.stop()
      })
      stream = null
    }

    function fail(error: unknown) {
      stopCapture()
      if (mounted) onError(source, captureMessage(error, source))
    }

    async function transcribeSegment(audio: Blob, timestamp: number, capturedGeneration: number) {
      if (!audio.size || stopped) return
      try {
        const clip = await audio.arrayBuffer()
        if (stopped || capturedGeneration !== generation.current) return
        const requestId = crypto.randomUUID()
        const text = await window.desktop.transcribe({
          audio: clip, source, requestId, timestamp, generation: capturedGeneration
        })
        if (text && mounted && !stopped && capturedGeneration === generation.current) {
          onTranscript({
            id: requestId, source, timestamp, text, generation: capturedGeneration, isFinal: true
          })
        }
      } catch (error) {
        if (mounted && !stopped && capturedGeneration === generation.current) onError(source, messageOf(error))
      }
    }

    function queueTranscription(audio: Blob, timestamp: number, capturedGeneration: number) {
      if (!audio.size || stopped) return
      if (queuedTranscriptions >= 2) {
        fail(new Error('Transcription is falling behind. Capture stopped to limit queued audio.'))
        return
      }
      queuedTranscriptions += 1
      transcriptionQueue = transcriptionQueue.then(() => transcribeSegment(audio, timestamp, capturedGeneration))
        .finally(() => { queuedTranscriptions -= 1 })
    }

    function startSegment() {
      if (stopped || !stream?.active) return
      try {
        const current = new MediaRecorder(stream, recorderOptions())
        const chunks: Blob[] = []
        recorder = current
        segmentStartedAt = Date.now()
        segmentGeneration = generation.current
        const capturedGeneration = segmentGeneration
        current.ondataavailable = ({ data }) => {
          if (data.size) chunks.push(data)
        }
        current.onerror = () => fail(new Error('The audio recorder could not capture this source.'))
        current.onstop = () => {
          if (recorder === current) recorder = null
          if (stopped) return
          queueTranscription(new Blob(chunks, { type: 'audio/webm' }), segmentStartedAt, capturedGeneration)
          startSegment()
        }
        current.start()
        segmentTimer = window.setTimeout(() => {
          if (current.state === 'recording') current.stop()
        }, 8_000)
      } catch (error) {
        fail(error)
      }
    }

    async function start() {
      try {
        if (!stream && source === 'microphone') {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              ...(deviceId && { deviceId: { exact: deviceId } }),
              echoCancellation: true
            },
            video: false
          })
        }
        if (!mounted || stopped) {
          stream?.getTracks().forEach((track) => track.stop())
          return
        }
        if (!stream?.getAudioTracks().some((track) => track.readyState === 'live')) {
          throw new Error(`${source === 'microphone' ? 'Microphone' : 'System audio'} did not provide a live audio track.`)
        }
        stream.getTracks().forEach((track) => {
          track.onended = () => fail(new DOMException('Audio source disconnected.', 'NotReadableError'))
        })
        startSegment()
      } catch (error) {
        fail(error)
      }
    }

    void start()
    return () => {
      mounted = false
      stopCapture()
    }
  }, [deviceId, enabled, onError, onTranscript, source, suppliedStream])

  return null
}
