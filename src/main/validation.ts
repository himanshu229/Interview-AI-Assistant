import { z } from 'zod'
import {
  defaultScreenshotShortcuts, defaultShortcuts, defaultWindowOpacity, hideShortcut, initialConfig, isGlobalShortcut,
  legacyScreenshotShortcuts, maxInstructionsLength, maxJobDescriptionLength, maxQuestionLength, minWindowOpacity, responseLengths,
  screenshotActions, shortcutActions, shortcutsOverlap, styles
} from '../shared/contract'
import type { Preferences, SessionConfig } from '../shared/contract'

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
  .regex(/^(?:mod|ctrl|cmd)\+(?:(?:shift|alt)\+){0,2}(?:enter|delete|backspace|[a-z])$/)
const shortcutsSchema = z.strictObject({
  answerFromTranscript: shortcutSchema,
  clearTranscript: shortcutSchema,
  clearQuestion: shortcutSchema,
  focusChat: shortcutSchema,
  clearResponse: shortcutSchema
}).refine((shortcuts) => new Set(Object.values(shortcuts)).size === shortcutActions.length,
  'Each keyboard shortcut must be unique.')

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
  .refine(({ shortcuts }) => Object.values(shortcuts).every(isGlobalShortcut),
    'Keyboard shortcuts need Ctrl or Cmd with Shift or Alt.')
  .refine(({ shortcuts }) => Object.values(shortcuts).every((shortcut) => !shortcutsOverlap(shortcut, hideShortcut)),
    'Ctrl/Cmd+Shift+H is reserved for hiding or showing the app.')
export const sessionSetupSchema = settingsFields.pick({ style: true, natural: true }).extend({ config: configSchema })
// Version 2 moved workspace shortcuts to Shift combinations when they became system-wide.
export const shortcutVersion = 2

export const preferencesSchema: z.ZodType<Preferences> = z.strictObject({
  config: z.union([configSchema, legacyConfigSchema]).nullable(),
  shortcutVersion: z.union([z.literal(1), z.literal(shortcutVersion)]).optional(),
  settings: settingsFields.extend({
    shortcuts: shortcutsSchema.default(defaultShortcuts),
    screenshotShortcuts: screenshotShortcutsSchema.default(defaultScreenshotShortcuts),
    windowWidth: z.int().optional(),
    windowHeight: z.int().optional(),
    windowOpacity: settingsFields.shape.windowOpacity.default(defaultWindowOpacity),
    speechModel: settingsFields.shape.speechModel.default(''),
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
  if (savedShortcutVersion !== shortcutVersion) {
    // Plain Ctrl/Cmd bindings would take over editing keys in other apps once registered system-wide.
    for (const action of shortcutActions) {
      if (isGlobalShortcut(updatedShortcuts[action])) continue
      const replacement = defaultShortcuts[action]
      const taken = shortcutActions.some((other) => other !== action &&
          shortcutsOverlap(replacement, updatedShortcuts[other])) ||
        screenshotActions.some((other) => shortcutsOverlap(replacement, updatedScreenshotShortcuts[other]))
      if (!taken) updatedShortcuts[action] = replacement
    }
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
