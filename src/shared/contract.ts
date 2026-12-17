export const responseLengths = ['Short', 'Balanced', 'Detailed'] as const
export const styles = ['Direct', 'Structured', 'Example-led'] as const
export const shortcutKeys = ['F', 'J', 'K', 'L', 'M', 'P', 'Q', 'T'] as const
export const maxQuestionLength = 12_000
export const maxInstructionsLength = 4_000
export const maxJobDescriptionLength = 8_000
export const maxSpeechLength = 1_500
export const minWindowOpacity = 40
export const defaultWindowOpacity = 80

export interface SessionConfig {
  company: string
  position: string
  instructions: string
  jobDescription: string
  responseLength: (typeof responseLengths)[number]
}

export interface Settings {
  model: string
  temperature: number
  maxTokens: number
  style: (typeof styles)[number]
  focusKey: (typeof shortcutKeys)[number]
  pauseKey: (typeof shortcutKeys)[number]
  protectWindow: boolean
  windowOpacity: number
  natural: boolean
  tokenBudget: number | null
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
  tokensUsed: number
}

export interface Session {
  id: string
  config: SessionConfig
  status: 'running' | 'paused'
}

export type OpenAIConnection =
  | { status: 'checking' }
  | { status: 'missing'; legacyMacKey: boolean }
  | { status: 'failed'; message: string }
  | { status: 'connected'; models: string[] }

export type OpenAIAction = { action: 'connect'; key: string } | { action: 'reconnect' | 'delete' }

export interface Snapshot extends Preferences {
  session: Session | null
  openAI: OpenAIConnection
  isMac: boolean
}

// The models endpoint supplies IDs, not sampling capabilities. Omit temperature
// for reasoning models and unfamiliar families rather than sending a bad request.
export function supportsTemperature(model: string): boolean {
  return /^(?:ft:)?gpt-4(?:o|\.1)(?:-|:|$)/.test(model)
}

export type SessionAction = 'pause' | 'resume' | 'end'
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
  startSession: [SessionConfig, void]
  controlSession: [SessionAction, void]
  ask: [{ question: string; requestId: string }, void]
  microphone: [boolean, boolean]
  transcribe: [ArrayBuffer, string]
  speak: [string, ArrayBuffer]
  stopSpeech: [void, void]
  closeWindow: [void, void]
}

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string }

export type Desktop = {
  [K in keyof Commands]: (payload: Commands[K][0]) => Promise<Commands[K][1]>
} & {
  onSession: (listener: (session: Session | null) => void) => () => void
  onTokenUsage: (listener: (tokensUsed: number) => void) => () => void
  onDelta: (listener: (delta: AnswerDelta) => void) => () => void
}
