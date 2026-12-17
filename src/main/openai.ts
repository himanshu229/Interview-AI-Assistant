import OpenAI from 'openai'
import { supportsTemperature } from '../shared/contract'
import type { SessionConfig, Settings } from '../shared/contract'
import { modelSchema, UserError } from './validation'

function providerError(code?: string | null, status?: number, param?: string | null) {
  if (status === 401 || code === 'invalid_api_key') return new UserError('OpenAI rejected the API key. Check your key in Settings.')
  if (status === 403) return new UserError('This key does not have access. Check your OpenAI project permissions.')
  if (code === 'insufficient_quota') return new UserError('OpenAI quota exhausted. Check your billing and usage limits.')
  if (status === 429 || code === 'rate_limit_exceeded') return new UserError('OpenAI rate limit reached. Wait a moment before retrying.')
  if (status === 404 || param === 'model' || code === 'model_not_found') {
    return new UserError('Model unavailable. Choose another model in Settings or restart to refresh the list.')
  }
  if (status === 408 || code === 'timeout') return new UserError('OpenAI timed out. Try a shorter request.')
  if (code === 'context_length_exceeded') return new UserError('This request is too long. Shorten the question or instructions.')
  if (status === 400 || status === 422 || code === 'unsupported_parameter') {
    return new UserError('OpenAI cannot use this input or model configuration. Check the input or choose another model.')
  }
  return new UserError('OpenAI could not complete the request. Try again in a moment.')
}

async function request<T>(
  apiKey: string,
  signal: AbortSignal,
  perform: (client: OpenAI, signal: AbortSignal) => Promise<T>
): Promise<T> {
  const client = new OpenAI({
    apiKey, baseURL: 'https://api.openai.com/v1', project: null, organization: null,
    timeout: 60_000, maxRetries: 0, logLevel: 'off'
  })
  const timeout = AbortSignal.timeout(120_000)
  try {
    signal.throwIfAborted()
    return await perform(client, AbortSignal.any([signal, timeout]))
  } catch (error) {
    if (signal.aborted) throw new UserError('The request was stopped.')
    if (timeout.aborted || error instanceof OpenAI.APIConnectionTimeoutError) throw providerError('timeout')
    if (error instanceof OpenAI.APIConnectionError) throw new UserError('Cannot reach OpenAI. Check your internet connection.')
    if (error instanceof OpenAI.APIError) throw providerError(error.code, error.status, error.param)
    throw error
  }
}

export async function fetchModels(apiKey: string, signal: AbortSignal) {
  return request(apiKey, signal, async (client, signal) => {
    const { data } = await client.models.list({ signal })
    const available = data.map((model) => model.id)
    const text = available.filter((id) => modelSchema.safeParse(id).success)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    if (!text.length) throw new UserError('This OpenAI project has no compatible text models. Check its model access.')
    const speech = ['gpt-transcribe', 'gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1']
      .find((id) => available.includes(id))
    return { text, speech }
  })
}

function instructions(config: SessionConfig, settings: Settings): string {
  return [
    'Help the user answer an interview question. Be accurate, clear, and avoid unnecessary jargon.',
    'Do not invent experience or company-specific expectations. Use company and role only as relevant context.',
    `Context: ${JSON.stringify({ company: config.company, position: config.position })}.`,
    `Presentation style: ${settings.style}. Requested formats: ${config.formats.join(', ')}.`,
    'If short and detailed are both selected, give a short answer first, then the details.',
    'When code is requested, give working code in language-labelled Markdown fences and explain how it works.',
    config.natural ? 'Use simple, conversational language that sounds natural when spoken.' : '',
    config.instructions ? `Additional user instructions:\n${config.instructions}` : ''
  ].filter(Boolean).join('\n')
}

export async function answer(
  apiKey: string, question: string, config: SessionConfig, settings: Settings,
  signal: AbortSignal, onText: (text: string) => void
) {
  await request(apiKey, signal, async (client, signal) => {
    const stream = await client.responses.create({
      model: settings.model,
      instructions: instructions(config, settings),
      input: question,
      max_output_tokens: settings.maxTokens,
      ...(supportsTemperature(settings.model) && { temperature: settings.temperature }),
      stream: true,
      store: false
    }, { signal })

    let receivedText = false
    for await (const event of stream) {
      signal.throwIfAborted()
      switch (event.type) {
        case 'response.output_text.delta':
        case 'response.refusal.delta':
          if (event.delta) {
            receivedText = true
            onText(event.delta)
          }
          break
        case 'response.completed':
          if (!receivedText) throw new UserError('No text was returned. Try another model or a higher token limit.')
          return
        case 'response.incomplete':
          throw new UserError(event.response.incomplete_details?.reason === 'max_output_tokens'
            ? 'Response limit reached. Increase the maximum tokens in Settings.'
            : 'OpenAI could not finish this answer. Try rephrasing the question.')
        case 'response.failed':
          throw providerError(event.response.error?.code)
        case 'error':
          throw providerError(event.code, undefined, event.param)
      }
    }
    throw new UserError('The response stream was interrupted. Check your connection and retry.')
  })
}

export async function transcribe(apiKey: string, audio: ArrayBuffer, model: string, signal: AbortSignal) {
  return request(apiKey, signal, async (client, signal) => {
    const transcription = await client.audio.transcriptions.create({
      file: new File([audio], 'question.webm', { type: 'audio/webm' }),
      model, response_format: 'json'
    }, { signal })
    const text = transcription.text.trim()
    if (!text) throw new UserError('No speech detected. Check your microphone and try again.')
    return text
  })
}
