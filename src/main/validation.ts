import { z } from 'zod'
import {
  defaultWindowOpacity, initialConfig, maxInstructionsLength, maxJobDescriptionLength,
  maxQuestionLength, minWindowOpacity, responseLengths, styles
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

const settingsFields = z.strictObject({
  model: z.union([z.literal(''), modelSchema]),
  speechModel: z.string().max(200),
  style: z.enum(styles),
  protectWindow: z.boolean(),
  windowOpacity: z.int().min(minWindowOpacity).max(100),
  natural: z.boolean(),
  microphoneDevice: z.string().max(256),
  systemAudioSource: z.literal('default')
})
const legacyShortcutKeys = ['F', 'J', 'K', 'L', 'M', 'P', 'Q', 'T'] as const
const legacyStyles: Record<string, (typeof styles)[number]> = {
  Direct: 'Bullet points', Structured: 'Script + bullets', 'Example-led': 'Full script'
}

export const settingsSchema = settingsFields
export const sessionSetupSchema = settingsFields.pick({ style: true, natural: true }).extend({ config: configSchema })

export const preferencesSchema: z.ZodType<Preferences> = z.strictObject({
  config: z.union([configSchema, legacyConfigSchema]).nullable(),
  settings: settingsFields.extend({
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
}).transform(({ config, settings }): Preferences => {
  const {
    windowWidth: _legacyWidth, windowHeight: _legacyHeight, temperature: _legacyTemperature,
    tokenBudget: _legacyBudget, maxTokens: _legacyMaxTokens, focusKey: _legacyFocusKey,
    pauseKey: _legacyPauseKey, natural, ...currentSettings
  } = settings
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
    settings: { ...currentSettings, natural: natural ?? (config && 'natural' in config ? config.natural : true) }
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
  source: z.enum(['microphone', 'system'])
})
