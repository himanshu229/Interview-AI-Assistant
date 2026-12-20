import packageMetadata from '../../package.json' with { type: 'json' }

export const appName = packageMetadata.productName

export const responseLengths = ['Short', 'Balanced', 'Detailed'] as const
export const styles = ['Bullet points', 'Script + bullets', 'Full script'] as const
// `auto` uses the lowest effort the model supports, and a little more for design, coding, and screenshot questions.
export const reasoningEfforts = ['auto', 'fastest', 'low', 'medium', 'high', 'default'] as const
export type ReasoningPreference = (typeof reasoningEfforts)[number]
export const shortcutActions = [
  'answerFromTranscript', 'clearTranscript', 'clearQuestion', 'focusChat', 'clearResponse',
  'scrollResponseUp', 'scrollResponseDown'
] as const
export type ShortcutAction = (typeof shortcutActions)[number]

export type KeyboardShortcuts = Record<ShortcutAction, string>
// Most workspace shortcuts use Shift to avoid taking over common editing keys.
export const defaultShortcuts: KeyboardShortcuts = {
  answerFromTranscript: 'mod+enter',
  clearTranscript: 'mod+delete',
  clearQuestion: 'mod+shift+d',
  focusChat: 'mod+shift+c',
  clearResponse: 'mod+shift+delete',
  scrollResponseUp: 'mod+shift+up',
  scrollResponseDown: 'mod+shift+down'
}

export function isGlobalShortcut(action: ShortcutAction, shortcut: string) {
  if (action === 'clearTranscript' && /^(mod|ctrl|cmd)\+delete$/.test(shortcut)) return true
  if (action === 'answerFromTranscript' && /^(mod|ctrl|cmd)\+enter$/.test(shortcut)) return true
  const modifiers = shortcut.split('+').slice(1, -1)
  return modifiers.includes('shift') || modifiers.includes('alt')
}

// Screenshot shortcuts are registered system-wide so they work while another app is focused.
export const screenshotActions = ['fullScreen', 'selectArea'] as const
export type ScreenshotAction = (typeof screenshotActions)[number]
export type ScreenshotShortcuts = Record<ScreenshotAction, string>
export const defaultScreenshotShortcuts: ScreenshotShortcuts = {
  fullScreen: 'mod+/',
  selectArea: 'mod+shift+/'
}
// Earlier releases shipped these defaults; saved copies are moved to the current defaults once.
export const legacyScreenshotShortcuts: ScreenshotShortcuts = {
  fullScreen: 'mod+shift+s',
  selectArea: 'ctrl+shift+a'
}
export const hideShortcut = 'mod+shift+h'

// `mod` can mean Ctrl or Cmd, so it overlaps either explicit modifier with the same keys.
export function shortcutsOverlap(first: string, second: string) {
  const [firstModifier, ...firstKeys] = first.split('+')
  const [secondModifier, ...secondKeys] = second.split('+')
  return firstKeys.join('+') === secondKeys.join('+') &&
    (firstModifier === secondModifier || firstModifier === 'mod' || secondModifier === 'mod')
}

export const styleDescriptions: Record<(typeof styles)[number], string> = {
  'Bullet points': 'Concise talking points to glance at.',
  'Script + bullets': 'Key bullets with conversational sentences.',
  'Full script': 'Word-for-word paragraphs to speak.'
}
export const maxQuestionLength = 12_000
export const maxInstructionsLength = 4_000
export const maxJobDescriptionLength = 8_000
// About 15,000 tokens; the whole text is sent with every question, so it is kept bounded.
export const maxPreparedAnswersLength = 60_000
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
  reasoningEffort: ReasoningPreference
  speechModel: string
  style: (typeof styles)[number]
  protectWindow: boolean
  windowOpacity: number
  natural: boolean
  microphoneDevice: string
  systemAudioSource: string
  shortcuts: KeyboardShortcuts
  screenshotShortcuts: ScreenshotShortcuts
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
  // Text from a clip that is still being spoken; the clip's final text replaces it.
  preview?: boolean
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

// The prepared answers PDF saved on this device; the text itself stays in the main process.
export interface PreparedAnswersStatus {
  name: string
  pages: number
  characters: number
  updatedAt: number
}

export type PreparedAnswersAction = { action: 'upload' | 'remove' }

export type OpenAIAction = { action: 'connect'; key: string } | { action: 'reconnect' | 'delete' }

export interface Snapshot extends Preferences {
  session: Session | null
  openAI: OpenAIConnection
  systemAudioSupported: boolean
  preparedAnswers: PreparedAnswersStatus | null
  // Shortcuts the OS refused to register system-wide.
  unavailableShortcuts: GlobalShortcutAction[]
}

export type GlobalShortcutAction = ShortcutAction | ScreenshotAction

export interface AnswerDelta {
  requestId: string
  text: string
}

export type ScreenshotEvent =
  | { status: 'ready'; token: string; action: ScreenshotAction }
  | { status: 'error'; message: string }

export interface SelectionRect {
  x: number
  y: number
  width: number
  height: number
}

export interface Commands {
  snapshot: [void, Snapshot]
  setSettingsOpen: [boolean, void]
  saveSettings: [Settings, Pick<Snapshot, 'settings' | 'unavailableShortcuts'>]
  openAIStatus: [void, OpenAIConnection]
  manageOpenAI: [OpenAIAction, OpenAIConnection]
  managePreparedAnswers: [PreparedAnswersAction, PreparedAnswersStatus | null]
  checkAccess: [void, void]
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
    preview: boolean
  }, string]
  analyzeScreenshot: [{ token: string; requestId: string }, void]
  finishSelection: [SelectionRect | null, void]
  closeWindow: [void, void]
  dragWindow: ['start' | 'end', void]
  restoreWindow: [void, void]
}

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string }

export type Desktop = {
  [K in keyof Commands]: (payload: Commands[K][0]) => Promise<Commands[K][1]>
} & {
  onSession: (listener: (session: Session | null) => void) => () => void
  onDelta: (listener: (delta: AnswerDelta) => void) => () => void
  onTranscription: (listener: (delta: TranscriptionDelta) => void) => () => void
  onScreenshot: (listener: (event: ScreenshotEvent) => void) => () => void
  // Workspace shortcuts pressed while another app had focus.
  onShortcut: (listener: (action: ShortcutAction) => void) => () => void
}
