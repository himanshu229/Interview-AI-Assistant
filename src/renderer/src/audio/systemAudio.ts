import { appName } from '../../../shared/contract'
import { messageOf } from '../store'

const isMac = /Mac/.test(navigator.userAgent)

const accessMessage = isMac
  ? `System audio access is off. Allow ${appName} in System Settings > Privacy & Security > ` +
    'Screen & System Audio Recording > System Audio Recording Only, then start again.'
  : 'System audio could not be captured. Check that an audio output device is available, then start again.'

export function systemAudioError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') return accessMessage
    if (error.name === 'NotFoundError') return 'No supported system-audio source is available.'
    if (error.name === 'NotReadableError') return accessMessage
  }
  return messageOf(error)
}

const microphoneSettings = isMac
  ? 'System Settings > Privacy & Security > Microphone'
  : 'Settings > Privacy & security > Microphone'

// Opens and immediately releases the default microphone so a session never starts without one.
// Windows reports a blocked privacy setting only when capture is attempted, so a status check is not enough.
export async function probeMicrophone() {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (error) {
    if (error instanceof DOMException) {
      if (error.name === 'NotFoundError') throw new Error('No microphone was found. Connect one, then start again.')
      if (['NotAllowedError', 'PermissionDeniedError', 'NotReadableError'].includes(error.name)) {
        throw new Error(`The microphone could not be opened. Allow ${appName} in ${microphoneSettings} ` +
          'and close other apps using it, then start again.')
      }
    }
    throw error
  }
  const live = stream.getAudioTracks().some((track) => track.readyState === 'live')
  stream.getTracks().forEach((track) => track.stop())
  if (!live) throw new Error(`Microphone access is off. Allow ${appName} in ${microphoneSettings}, then start again.`)
}

// The main process chooses the screen and loopback audio, so this opens without a picker.
// Only the audio is kept; the tiny video track is required by the API and stopped at once.
export async function openSystemAudio() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    audio: true,
    video: { width: 16, height: 16, frameRate: 1 }
  })
  stream.getVideoTracks().forEach((track) => track.stop())
  const audioTracks = stream.getAudioTracks()
  // macOS returns an already-ended track when System Audio Recording permission is missing.
  if (!audioTracks.some((track) => track.readyState === 'live')) {
    audioTracks.forEach((track) => track.stop())
    throw new Error(accessMessage)
  }
  return new MediaStream(audioTracks)
}
