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

// Clips end at a short pause so each phrase is transcribed as soon as it is spoken.
const speechLevel = 0.012
const pauseMs = 600
const minSpeechMs = 250
const maxClipMs = 6_000
const maxSilentClipMs = 10_000
const levelCheckMs = 50
// While speech continues, the audio so far is transcribed this often so words show within ~2 seconds.
const previewMs = 1_500
const chunkMs = 250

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
    let levelTimer = 0
    let audioContext: AudioContext | null = null
    let analyser: AnalyserNode | null = null
    let samples: Float32Array<ArrayBuffer> | null = null
    let stopped = false
    let mounted = true
    let segmentStartedAt = 0
    let segmentGeneration = generation.current
    let queuedTranscriptions = 0
    let transcriptionQueue = Promise.resolve()

    function stopCapture() {
      stopped = true
      window.clearInterval(levelTimer)
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      void audioContext?.close().catch(() => undefined)
      audioContext = null
      analyser = null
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

    async function transcribeSegment(
      audio: Blob, id: string, timestamp: number, capturedGeneration: number, preview: boolean
    ) {
      if (!audio.size || stopped) return
      let text = ''
      try {
        const clip = await audio.arrayBuffer()
        if (stopped || capturedGeneration !== generation.current) return
        text = await window.desktop.transcribe({
          audio: clip, source, requestId: id, timestamp, generation: capturedGeneration, preview
        })
      } catch (error) {
        // A failed preview is harmless: the clip's final transcription follows.
        if (!preview && mounted && !stopped && capturedGeneration === generation.current) {
          onError(source, messageOf(error))
        }
      }
      // The final result is always reported; empty final text removes any preview left on screen.
      if ((text || !preview) && mounted && !stopped && capturedGeneration === generation.current) {
        onTranscript({ id, source, timestamp, text, generation: capturedGeneration, isFinal: !preview, preview })
      }
    }

    function queueTranscription(
      audio: Blob, id: string, timestamp: number, capturedGeneration: number, preview = false
    ) {
      if (!audio.size || stopped) return
      if (queuedTranscriptions >= 4) {
        fail(new Error('Transcription is falling behind. Capture stopped to limit queued audio.'))
        return
      }
      queuedTranscriptions += 1
      transcriptionQueue = transcriptionQueue
        .then(() => transcribeSegment(audio, id, timestamp, capturedGeneration, preview))
        .finally(() => { queuedTranscriptions -= 1 })
    }

    // Root-mean-square loudness of the latest audio frame, from 0 (silence) to 1.
    function inputLevel() {
      if (!analyser || !samples) return 0
      analyser.getFloatTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) sum += sample * sample
      return Math.sqrt(sum / samples.length)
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
        // Previews and the final text share this ID, so the final replaces the preview in place.
        const segmentId = crypto.randomUUID()
        const startedAt = segmentStartedAt
        let speechMs = 0
        let lastSpeechAt = 0
        let lastPreviewAt = startedAt
        current.ondataavailable = ({ data }) => {
          if (data.size) chunks.push(data)
        }
        current.onerror = () => fail(new Error('The audio recorder could not capture this source.'))
        current.onstop = () => {
          window.clearInterval(levelTimer)
          if (recorder === current) recorder = null
          if (stopped) return
          // Silent clips are dropped: they cost a request and make the model invent filler words.
          if (speechMs >= minSpeechMs) {
            queueTranscription(new Blob(chunks, { type: 'audio/webm' }), segmentId, startedAt, capturedGeneration)
          }
          startSegment()
        }
        current.start(chunkMs)
        levelTimer = window.setInterval(() => {
          if (current.state !== 'recording') return
          const now = Date.now()
          if (inputLevel() >= speechLevel) {
            speechMs += levelCheckMs
            lastSpeechAt = now
          }
          const elapsed = now - startedAt
          const pausedAfterSpeech = speechMs >= minSpeechMs && now - lastSpeechAt >= pauseMs
          if (pausedAfterSpeech || (elapsed >= maxClipMs && speechMs > 0) || elapsed >= maxSilentClipMs) {
            current.stop()
            return
          }
          // Skipped while earlier audio is still being transcribed, so previews never pile up.
          if (speechMs >= minSpeechMs && now - lastPreviewAt >= previewMs && queuedTranscriptions === 0 &&
              chunks.length) {
            lastPreviewAt = now
            queueTranscription(new Blob(chunks, { type: 'audio/webm' }), segmentId, startedAt, capturedGeneration, true)
          }
        }, levelCheckMs)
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
        audioContext = new AudioContext()
        analyser = audioContext.createAnalyser()
        analyser.fftSize = 1024
        samples = new Float32Array(analyser.fftSize)
        audioContext.createMediaStreamSource(stream).connect(analyser)
        await audioContext.resume()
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
