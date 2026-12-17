export const responseLengths = ['Short', 'Balanced', 'Detailed'] as const
export const styles = ['Bullet points', 'Script + bullets', 'Full script'] as const
export const shortcutActions = [
  'answerFromTranscript', 'clearTranscript', 'clearQuestion', 'focusChat', 'clearResponse'
] as const
export type ShortcutAction = (typeof shortcutActions)[number]

export type KeyboardShortcuts = Record<ShortcutAction, string>
export const defaultShortcuts: KeyboardShortcuts = {
  answerFromTranscript: 'mod+enter',
  clearTranscript: 'mod+shift+delete',
  clearQuestion: 'mod+d',
  focusChat: 'mod+c',
  clearResponse: 'mod+delete'
}

export const styleDescriptions: Record<(typeof styles)[number], string> = {
  'Bullet points': 'Concise talking points to glance at.',
  'Script + bullets': 'Key bullets with conversational sentences.',
  'Full script': 'Word-for-word paragraphs to speak.'
}
export const maxQuestionLength = 12_000
export const maxInstructionsLength = 4_000
export const maxJobDescriptionLength = 8_000
export const minWindowOpacity = 40
export const defaultWindowOpacity = 90

export interface SessionConfig {
  company: string
  position: string
  instructions: string
  jobDescription: string
  responseLength: (typeof responseLengths)[number]
}

export interface Settings {
  model: string
  speechModel: string
  style: (typeof styles)[number]
  protectWindow: boolean
  windowOpacity: number
  natural: boolean
  microphoneDevice: string
  systemAudioSource: string
  shortcuts: KeyboardShortcuts
}

export interface SessionSetup extends Pick<Settings, 'style' | 'natural'> {
  config: SessionConfig
}

export const initialConfig: SessionConfig = {
  company: '',
  position: '',
  instructions: '',
  jobDescription: '',
  responseLength: 'Balanced'
}

export interface Preferences {
  config: SessionConfig | null
  settings: Settings
}

export interface Session {
  id: string
  config: SessionConfig
  style: Settings['style']
  natural: boolean
  startedAt: number
}

export type AudioSource = 'microphone' | 'system'

export interface AudioTranscript {
  id: string
  source: AudioSource
  timestamp: number
  text: string
  generation: number
  isFinal: boolean
}

export interface TranscriptionDelta {
  requestId: string
  source: AudioSource
  timestamp: number
  generation: number
  text: string
}

export type OpenAIConnection =
  | { status: 'checking' }
  | { status: 'missing'; legacyMacKey: boolean }
  | { status: 'failed'; message: string }
  | { status: 'connected'; models: string[]; speechModels: string[] }

export type OpenAIAction = { action: 'connect'; key: string } | { action: 'reconnect' | 'delete' }

export interface Snapshot extends Preferences {
  session: Session | null
  openAI: OpenAIConnection
  systemAudioSupported: boolean
}

export interface AnswerDelta {
  requestId: string
  text: string
}

export interface Commands {
  snapshot: [void, Snapshot]
  setSettingsOpen: [boolean, void]
  saveSettings: [Settings, Settings]
  openAIStatus: [void, OpenAIConnection]
  manageOpenAI: [OpenAIAction, OpenAIConnection]
  startSession: [SessionSetup, Settings]
  endSession: [void, void]
  ask: [{ question: string; requestId: string }, void]
  microphone: [boolean, boolean]
  systemAudio: [boolean, boolean]
  transcribe: [{
    audio: ArrayBuffer
    source: AudioSource
    requestId: string
    timestamp: number
    generation: number
  }, string]
  closeWindow: [void, void]
  restoreWindow: [void, void]
}

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string }

export type Desktop = {
  [K in keyof Commands]: (payload: Commands[K][0]) => Promise<Commands[K][1]>
} & {
  onSession: (listener: (session: Session | null) => void) => () => void
  onDelta: (listener: (delta: AnswerDelta) => void) => () => void
  onTranscription: (listener: (delta: TranscriptionDelta) => void) => () => void
}
