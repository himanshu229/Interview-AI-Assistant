import { z } from 'zod'
import {
  formats, maxInstructionsLength, maxQuestionLength, shortcutKeys, styles
} from '../shared/contract'
import type { Preferences, SessionConfig, Settings } from '../shared/contract'

export class UserError extends Error {}

export const apiKeySchema = z.string().max(512).trim()
  .regex(/^[\x21-\x7e]{8,512}$/, 'Enter a valid OpenAI API key without spaces.')

export const configSchema = z.strictObject({
  company: z.string().trim().min(1, 'Enter a company name.').max(120),
  position: z.string().trim().min(1, 'Enter a position.').max(120),
  instructions: z.string().trim().max(maxInstructionsLength),
  formats: z.array(z.enum(formats)).min(1, 'Select at least one response format.')
    .max(formats.length).refine((list) => new Set(list).size === list.length, 'Select each format once.'),
  natural: z.boolean()
})

const textFamily = /^(?:ft:)?(?:gpt-(?:4(?:o|\.1)|(?:[5-9]|\d{2,})(?:\.\d+)?)|o[1-9]\d*)(?:-|:|$)/
const incompatible = /audio|transcribe|tts|realtime|search|image|deep-research|instruct|embedding|chat-latest|o1-mini|o1-preview/i

export const modelSchema = z.string().max(200)
  .regex(/^[\w.:-]+$/)
  .refine((id) => textFamily.test(id) && !incompatible.test(id), 'Choose a compatible text model in Settings.')

const settingsFields = z.strictObject({
  model: z.union([z.literal(''), modelSchema]),
  temperature: z.number().min(0).max(2),
  maxTokens: z.int().min(64).max(16_384),
  style: z.enum(styles),
  focusKey: z.enum(shortcutKeys),
  pauseKey: z.enum(shortcutKeys),
  protectWindow: z.boolean()
})
const distinctShortcuts = (settings: Settings) => settings.focusKey !== settings.pauseKey
const shortcutError = 'Choose different shortcuts.'

export const settingsSchema = settingsFields.refine(distinctShortcuts, shortcutError)

export const preferencesSchema: z.ZodType<Preferences> = z.strictObject({
  // Accept the retired field only when reading preferences from older versions.
  config: configSchema.extend({ minutes: z.int().optional() })
    .transform(({ minutes: _legacyMinutes, ...config }): SessionConfig => config)
    .nullable(),
  settings: settingsFields.extend({ windowWidth: z.int().optional(), windowHeight: z.int().optional() })
    .transform(({ windowWidth: _legacyWidth, windowHeight: _legacyHeight, ...settings }): Settings => settings)
    .pipe(settingsSchema)
})

export const questionSchema = z.strictObject({
  question: z.string().trim().min(1, 'Enter a question first.').max(maxQuestionLength),
  requestId: z.uuid()
})

export const audioSchema = z.instanceof(ArrayBuffer).refine((audio) => {
  if (audio.byteLength < 4 || audio.byteLength > 20 * 1024 * 1024) return false
  return new DataView(audio).getUint32(0) === 0x1a45dfa3
}, 'Record a shorter question using the microphone.')
