import { z } from 'zod'
import {
  defaultScreenshotShortcuts, defaultShortcuts, defaultWindowOpacity, hideShortcut, initialConfig, isGlobalShortcut,
  legacyScreenshotShortcuts, maxInstructionsLength, maxJobDescriptionLength, maxNotesLength, maxQuestionLength, minWindowOpacity,
  reasoningEfforts, responseLengths, screenshotActions, shortcutActions, shortcutsOverlap, styles
} from '../shared/contract'
import type { Preferences, SessionConfig, ShortcutAction } from '../shared/contract'

export class UserError extends Error {}

export const apiKeySchema = z.string().max(512).trim()
  .regex(/^[\x21-\x7e]{8,512}$/, 'Enter a valid OpenAI API key without spaces.')

const configFields = {
  company: z.string().trim().min(1, 'Enter a company name.').max(120),
  position: z.string().trim().min(1, 'Enter a position.').max(120),
  instructions: z.string().trim().max(maxInstructionsLength)
}

const configSchema = z.strictObject({
  ...configFields,
  jobDescription: z.string().trim().max(maxJobDescriptionLength),
  responseLength: z.enum(responseLengths)
})

const legacyConfigSchema = z.strictObject({
  ...configFields,
  formats: z.array(z.enum(['Short Answer', 'Detailed Answer', 'Technical Answer', 'Code With Explanation'])).min(1).max(4),
  natural: z.boolean(),
  minutes: z.int().optional()
})

const textFamily = /^(?:ft:)?(?:gpt-(?:4(?:o|\.1)|(?:[5-9]|\d{2,})(?:\.\d+)?)|o[1-9]\d*)(?:-|:|$)/
const incompatible = /audio|transcribe|tts|realtime|search|image|deep-research|instruct|embedding|chat-latest|o1-mini|o1-preview/i

export const modelSchema = z.string().max(200)
  .regex(/^[\w.:-]+$/)
  .refine((id) => textFamily.test(id) && !incompatible.test(id), 'Choose a compatible text model in Settings.')

const shortcutSchema = z.string().max(40)
  .regex(/^(?:mod|ctrl|cmd)\+(?:shift\+)?(?:alt\+)?(?:enter|delete|backspace|up|down|[a-z])$/)
  .transform((shortcut) => shortcut.replace(/\+backspace$/, '+delete'))
const shortcutsSchema = z.strictObject({
  answerFromTranscript: shortcutSchema,
  clearTranscript: shortcutSchema,
  clearQuestion: shortcutSchema,
  focusChat: shortcutSchema,
  clearResponse: shortcutSchema,
  scrollResponseUp: shortcutSchema,
  scrollResponseDown: shortcutSchema,
  enableInvisible: shortcutSchema
})

// Letter shortcuts need Shift or Alt so they never replace plain Ctrl/Cmd editing keys in other apps; `/` may stand alone.
const globalShortcutSchema = z.string().max(40)
  .regex(/^(?:mod|ctrl|cmd)\+(?:(?:shift\+(?:alt\+)?|alt\+)[a-z]|(?:shift\+)?(?:alt\+)?\/)$/,
    'Screenshot shortcuts need Ctrl or Cmd with / or with Shift or Alt and a letter.')
  .refine((shortcut) => !shortcutsOverlap(shortcut, hideShortcut), 'Ctrl/Cmd+Shift+H is reserved for hiding or showing the app.')
const screenshotShortcutsSchema = z.strictObject({
  fullScreen: globalShortcutSchema,
  selectArea: globalShortcutSchema
}).refine(({ fullScreen, selectArea }) => !shortcutsOverlap(fullScreen, selectArea),
  'Each screenshot shortcut must be unique.')

const settingsFields = z.strictObject({
  model: z.union([z.literal(''), modelSchema]),
  reasoningEffort: z.enum(reasoningEfforts),
  speechModel: z.string().max(200),
  style: z.enum(styles),
  protectWindow: z.boolean(),
  windowOpacity: z.int().min(minWindowOpacity).max(100),
  natural: z.boolean(),
  microphoneDevice: z.string().max(256),
  systemAudioSource: z.literal('default'),
  shortcuts: shortcutsSchema,
  screenshotShortcuts: screenshotShortcutsSchema
})
const legacyShortcutKeys = ['F', 'J', 'K', 'L', 'M', 'P', 'Q', 'T'] as const
const legacyStyles: Record<string, (typeof styles)[number]> = {
  Direct: 'Bullet points', Structured: 'Script + bullets', 'Example-led': 'Full script'
}

export const settingsSchema = settingsFields.refine(({ shortcuts, screenshotShortcuts }) =>
  screenshotActions.every((action) => Object.values(shortcuts)
    .every((shortcut) => !shortcutsOverlap(screenshotShortcuts[action], shortcut))),
'A screenshot shortcut matches another keyboard shortcut.')
  .refine(({ shortcuts }) => shortcutActions.every((action, index) =>
    shortcutActions.slice(index + 1).every((other) => !shortcutsOverlap(shortcuts[action], shortcuts[other]))),
    'Each keyboard shortcut must be unique.')
  .refine(({ shortcuts }) => shortcutActions.every((action) => isGlobalShortcut(action, shortcuts[action])),
    `Use Ctrl or Cmd with Shift or Alt, Ctrl/Cmd+${process.platform === 'darwin' ? 'Delete' : 'Backspace'} for Clear transcript, Ctrl/Cmd+Enter for Answer from transcript, or Ctrl/Cmd+I for Invisible.`)
  .refine(({ shortcuts }) => Object.values(shortcuts).every((shortcut) => !shortcutsOverlap(shortcut, hideShortcut)),
    'Ctrl/Cmd+Shift+H is reserved for hiding or showing the app.')
export const sessionSetupSchema = settingsFields.pick({ style: true, natural: true }).extend({
  config: configSchema,
  notes: z.string().max(maxNotesLength, `Shorten your notes to ${maxNotesLength} characters.`)
})
export const shortcutVersion = 4

export const preferencesSchema: z.ZodType<Preferences> = z.strictObject({
  config: z.union([configSchema, legacyConfigSchema]).nullable(),
  shortcutVersion: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(shortcutVersion)]).optional(),
  settings: settingsFields.extend({
    // Unknown saved shortcuts, such as ones renamed since, are dropped instead of blocking startup.
    shortcuts: shortcutsSchema.extend({
      scrollResponseUp: shortcutSchema.default(defaultShortcuts.scrollResponseUp),
      scrollResponseDown: shortcutSchema.default(defaultShortcuts.scrollResponseDown),
      enableInvisible: shortcutSchema.default(defaultShortcuts.enableInvisible)
    }).strip().default(defaultShortcuts),
    screenshotShortcuts: screenshotShortcutsSchema.default(defaultScreenshotShortcuts),
    windowWidth: z.int().optional(),
    windowHeight: z.int().optional(),
    windowOpacity: settingsFields.shape.windowOpacity.default(defaultWindowOpacity),
    speechModel: settingsFields.shape.speechModel.default(''),
    reasoningEffort: settingsFields.shape.reasoningEffort.default('auto'),
    microphoneDevice: settingsFields.shape.microphoneDevice.default(''),
    systemAudioSource: settingsFields.shape.systemAudioSource.default('default'),
    style: z.preprocess((style) => typeof style === 'string' ? legacyStyles[style] ?? style : style,
      settingsFields.shape.style),
    natural: settingsFields.shape.natural.optional(),
    temperature: z.number().min(0).max(2).optional(),
    tokenBudget: z.int().positive().nullable().optional(),
    maxTokens: z.int().min(64).max(16_384).optional(),
    focusKey: z.enum(legacyShortcutKeys).optional(),
    pauseKey: z.enum(legacyShortcutKeys).optional()
  }),
  tokensUsed: z.int().nonnegative().optional()
}).transform(({ config, settings, shortcutVersion: savedShortcutVersion }): Preferences => {
  const {
    windowWidth: _legacyWidth, windowHeight: _legacyHeight, temperature: _legacyTemperature,
    tokenBudget: _legacyBudget, maxTokens: _legacyMaxTokens, focusKey: _legacyFocusKey,
    pauseKey: _legacyPauseKey, natural, shortcuts, screenshotShortcuts, ...currentSettings
  } = settings
  const usesLegacyScreenshotDefaults = screenshotActions.every((action) =>
    screenshotShortcuts[action] === legacyScreenshotShortcuts[action])
  const updatedScreenshotShortcuts = usesLegacyScreenshotDefaults ? defaultScreenshotShortcuts : screenshotShortcuts
  const updatedShortcuts = { ...shortcuts }
  const canReplace = (action: ShortcutAction, moving?: ShortcutAction) =>
    shortcutActions.every((other) => other === action || other === moving ||
      !shortcutsOverlap(defaultShortcuts[action], updatedShortcuts[other])) &&
    screenshotActions.every((other) => !shortcutsOverlap(defaultShortcuts[action], updatedScreenshotShortcuts[other]))
  if ((savedShortcutVersion ?? 0) < 3) {
    // Move the old defaults together so Clear transcript can take the old Clear response binding.
    const responseUsesPlainDelete = updatedShortcuts.clearResponse === 'mod+delete'
    const moveResponse = responseUsesPlainDelete && canReplace('clearResponse', 'clearTranscript')
    if (['mod+shift+k', 'mod+shift+delete'].includes(updatedShortcuts.clearTranscript) &&
        canReplace('clearTranscript', moveResponse ? 'clearResponse' : undefined)) {
      updatedShortcuts.clearTranscript = defaultShortcuts.clearTranscript
    }
    if (['mod+shift+x', 'mod+delete'].includes(updatedShortcuts.clearResponse) && canReplace('clearResponse')) {
      updatedShortcuts.clearResponse = defaultShortcuts.clearResponse
    }
  }
  if ((savedShortcutVersion ?? 0) < 2) {
    for (const action of shortcutActions) {
      if (!isGlobalShortcut(action, updatedShortcuts[action]) && canReplace(action)) {
        updatedShortcuts[action] = defaultShortcuts[action]
      }
    }
  }
  if ((savedShortcutVersion ?? 0) < 4 && updatedShortcuts.answerFromTranscript === 'mod+shift+enter' &&
      canReplace('answerFromTranscript')) {
    updatedShortcuts.answerFromTranscript = defaultShortcuts.answerFromTranscript
  }
  let sessionConfig: SessionConfig | null = config && 'responseLength' in config ? config : null
  if (config && 'formats' in config) {
    sessionConfig = {
      ...initialConfig, company: config.company, position: config.position, instructions: config.instructions,
      responseLength: config.formats.includes('Detailed Answer') ? 'Detailed'
        : config.formats.includes('Short Answer') ? 'Short' : initialConfig.responseLength
    }
  }
  return {
    config: sessionConfig,
    settings: { ...currentSettings, shortcuts: updatedShortcuts, screenshotShortcuts: updatedScreenshotShortcuts,
      natural: natural ?? (config && 'natural' in config ? config.natural : true) }
  }
})

export const questionSchema = z.strictObject({
  question: z.string().trim().min(1, 'Enter a question first.').max(maxQuestionLength),
  asked: z.string().trim().min(1).max(maxQuestionLength),
  requestId: z.uuid()
})

const audioDataSchema = z.instanceof(ArrayBuffer).refine((audio) => {
  if (audio.byteLength < 4 || audio.byteLength > 20 * 1024 * 1024) return false
  return new DataView(audio).getUint32(0) === 0x1a45dfa3
}, 'The audio clip must be valid WebM and no larger than 20 MiB.')

export const audioSchema = z.strictObject({
  audio: audioDataSchema,
  source: z.enum(['microphone', 'system']),
  requestId: z.uuid(),
  timestamp: z.number().int().nonnegative(),
  generation: z.number().int().nonnegative(),
  preview: z.boolean()
})

export const screenshotRequestSchema = z.strictObject({
  token: z.uuid(),
  requestId: z.uuid()
})

const coordinate = z.number().finite().min(0).max(100_000)
export const selectionSchema = z.strictObject({
  x: coordinate, y: coordinate, width: coordinate, height: coordinate
}).nullable()
