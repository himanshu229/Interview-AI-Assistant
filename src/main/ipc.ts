import { dialog, ipcMain, systemPreferences } from 'electron'
import type { BrowserWindow } from 'electron'
import { z } from 'zod'
import { maxSpeechLength } from '../shared/contract'
import type { Commands, OpenAIConnection, Preferences, Reply } from '../shared/contract'
import { synthesize } from './native'
import { answer, fetchModels, transcribe } from './openai'
import { SessionManager } from './session'
import { hasLegacyMacKey, readKey, removeKey, savePreferences, storeKey } from './storage'
import { apiKeySchema, audioSchema, configSchema, questionSchema, settingsSchema, UserError } from './validation'

const openAIActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('connect'), key: apiKeySchema }),
  z.strictObject({ action: z.enum(['reconnect', 'delete']) })
])

export function attachDesktop(window: BrowserWindow, entry: string, initialPreferences: Preferences) {
  const contents = window.webContents
  const trusted = () => !contents.isDestroyed() && contents.getURL() === entry
  let preferences = initialPreferences
  let settingsOpen = false
  type Connected = { status: 'connected'; key: string; catalog: Awaited<ReturnType<typeof fetchModels>> }
  let openAI: Exclude<OpenAIConnection, { status: 'connected' }> | Connected = { status: 'checking' }
  let micEnabled = false
  const pending = new Map<keyof Commands, AbortController>()
  const startupController = new AbortController()

  function connectionStatus(): OpenAIConnection {
    return openAI.status === 'connected' ? { status: 'connected', models: openAI.catalog.text } : openAI
  }

  function requireConnection(): Connected {
    if (openAI.status !== 'connected') throw new UserError('Connect to OpenAI in Settings first.')
    return openAI
  }

  async function reconnect(signal: AbortSignal) {
    try {
      const key = await readKey(signal)
      openAI = key === null
        ? { status: 'missing', legacyMacKey: hasLegacyMacKey() }
        : { status: 'connected', key, catalog: await fetchModels(key, signal) }
    } catch (error) {
      if (error instanceof UserError) {
        openAI = { status: 'failed', message: error.message }
      } else {
        console.error('OpenAI reconnect failed:', error instanceof Error ? error.name : 'unknown')
        openAI = { status: 'failed', message: 'Could not reconnect to OpenAI. Please try again.' }
      }
    }
  }

  const startup = reconnect(startupController.signal)

  function handle<K extends keyof Commands>(
    channel: K,
    schema: z.ZodType<Commands[K][0]>,
    perform: (payload: Commands[K][0], signal: AbortSignal) => Commands[K][1] | Promise<Commands[K][1]>
  ) {
    ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<Reply<Commands[K][1]>> => {
      if (event.sender !== contents || event.senderFrame !== contents.mainFrame || !trusted()) {
        return { ok: false, error: 'This window is not allowed to perform that action.' }
      }
      if (args.length !== 1) return { ok: false, error: 'Invalid request.' }
      const input = schema.safeParse(args[0])
      if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? 'Invalid request.' }
      if (pending.has(channel)) return { ok: false, error: 'That action is already in progress.' }
      const controller = new AbortController()
      pending.set(channel, controller)
      try {
        return { ok: true, value: await perform(input.data, controller.signal) }
      } catch (error) {
        if (error instanceof UserError) return { ok: false, error: error.message }
        // Provider and OS exceptions can contain credentials. Never send or log their bodies.
        console.error(`Desktop action ${channel} failed:`, error instanceof Error ? error.name : 'unknown')
        return { ok: false, error: 'The desktop action failed. Please try again.' }
      } finally {
        pending.delete(channel)
      }
    })
  }

  function stopSessionWork() {
    micEnabled = false
    pending.get('ask')?.abort()
    pending.get('transcribe')?.abort()
    pending.get('speak')?.abort()
    pending.get('microphone')?.abort()
  }

  const sessions = new SessionManager((session) => {
    if (session?.status !== 'running') stopSessionWork()
    if (trusted()) contents.send('sessionChanged', session)
  })
  contents.on('did-start-loading', () => {
    stopSessionWork()
    settingsOpen = false
    applyWindowOpacity()
  })
  window.on('closed', () => {
    startupController.abort()
    pending.forEach((controller) => controller.abort())
  })
  window.on('close', (event) => {
    if (!sessions.current()) return
    const choice = dialog.showMessageBoxSync(window, {
      type: 'question', message: 'End the session and quit?',
      detail: 'Your settings will be kept, but questions and answers are not saved.',
      buttons: ['Keep working', 'End and quit'], cancelId: 0, defaultId: 0
    })
    if (choice !== 1) event.preventDefault()
  })

  function applyWindowSettings() {
    window.setContentProtection(preferences.settings.protectWindow)
    applyWindowOpacity()
  }

  function applyWindowOpacity() {
    window.setOpacity(settingsOpen ? 1 : preferences.settings.windowOpacity / 100)
  }

  function recordTokens(tokens: number | undefined) {
    if (tokens === undefined || tokens === 0) return
    const tokensUsed = preferences.tokensUsed + tokens
    if (!Number.isSafeInteger(tokens) || tokens < 0 || !Number.isSafeInteger(tokensUsed)) {
      throw new UserError('Could not record the token count reported by OpenAI.')
    }
    preferences = { ...preferences, tokensUsed }
    if (trusted()) contents.send('tokenUsageChanged', tokensUsed)
    try {
      savePreferences(preferences)
    } catch (error) {
      throw new UserError('Could not save token usage to disk. Check local disk space and permissions.', { cause: error })
    }
  }

  applyWindowSettings()
  contents.session.setPermissionCheckHandler((sender, permission, _origin, details) => {
    if (sender !== contents || !trusted() || !details.isMainFrame) return false
    if (permission === 'media') return micEnabled && details.mediaType === 'audio'
    return permission === 'speaker-selection' || permission === 'clipboard-sanitized-write'
  })
  contents.session.setPermissionRequestHandler((sender, permission, callback, details) => {
    const audioOnly = 'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio'
    const allowed = permission === 'media' ? micEnabled && audioOnly
      : permission === 'speaker-selection' || permission === 'clipboard-sanitized-write'
    callback(sender === contents && trusted() && details.isMainFrame && allowed)
  })

  handle('snapshot', z.void(), () => ({
    ...preferences, openAI: connectionStatus(), session: sessions.current(), isMac: process.platform === 'darwin'
  }))
  handle('openAIStatus', z.void(), async () => {
    await startup
    return connectionStatus()
  })
  handle('closeWindow', z.void(), () => window.close())
  handle('setSettingsOpen', z.boolean(), (open) => {
    settingsOpen = open
    applyWindowOpacity()
  })
  handle('saveSettings', settingsSchema, (settings) => {
    if (settings.model && settings.model !== preferences.settings.model &&
        (openAI.status !== 'connected' || !openAI.catalog.text.includes(settings.model))) {
      throw new UserError('Connect to OpenAI and choose an available model.')
    }
    const next = { ...preferences, settings }
    savePreferences(next)
    preferences = next
    applyWindowSettings()
    return settings
  })
  handle('manageOpenAI', openAIActionSchema, async (input, signal) => {
    await startup
    if (input.action === 'connect') {
      if (openAI.status !== 'missing') throw new UserError('Delete the saved key before adding another one.')
      const catalog = await fetchModels(input.key, signal)
      await storeKey(input.key, signal)
      openAI = { status: 'connected', key: input.key, catalog }
    } else if (input.action === 'reconnect') {
      if (openAI.status === 'failed') await reconnect(signal)
    } else if (openAI.status === 'connected' || openAI.status === 'failed') {
      const { response } = await dialog.showMessageBox(window, {
        type: 'question', message: 'Delete the saved OpenAI key from this device?',
        buttons: ['Cancel', 'Delete key'], cancelId: 0, defaultId: 0, signal
      })
      if (response === 1 && !signal.aborted) {
        removeKey()
        openAI = { status: 'missing', legacyMacKey: hasLegacyMacKey() }
        pending.get('ask')?.abort()
        pending.get('transcribe')?.abort()
        pending.get('microphone')?.abort()
      }
    }
    return connectionStatus()
  })
  handle('startSession', configSchema, (config) => {
    if (sessions.current()) throw new UserError('End the current session first.')
    const next = { ...preferences, config }
    savePreferences(next)
    preferences = next
    sessions.start(config)
  })
  handle('controlSession', z.enum(['pause', 'resume', 'end']), (action) => sessions.control(action))
  handle('ask', questionSchema, ({ question, requestId }, signal) => {
    const { config } = sessions.running()
    const { key, catalog } = requireConnection()
    if (!catalog.text.includes(preferences.settings.model)) throw new UserError('Choose an available model in Settings.')
    return answer(key, question, config, preferences.settings, signal, recordTokens, (text) => {
      if (!signal.aborted && trusted()) contents.send('answerDelta', { requestId, text })
    })
  })
  handle('microphone', z.boolean(), async (enabled, signal) => {
    if (!enabled) {
      pending.get('transcribe')?.abort()
      micEnabled = false
      return false
    }
    sessions.running()
    requireConnection()
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', message: 'Enable microphone dictation?',
      detail: "Recording starts only when you press Record. Stop & transcribe sends the clip to OpenAI. Only record with everyone's permission.",
      buttons: ['Cancel', 'Enable microphone'], cancelId: 0, defaultId: 0, signal
    })
    if (response !== 1 || signal.aborted) return false
    const allowed = process.platform === 'darwin'
      ? await systemPreferences.askForMediaAccess('microphone')
      : !['denied', 'restricted'].includes(systemPreferences.getMediaAccessStatus('microphone'))
    if (!allowed) throw new UserError('Microphone access denied. Enable it in your OS privacy settings.')
    if (signal.aborted) return false
    sessions.running()
    micEnabled = true
    return true
  })
  handle('transcribe', audioSchema, async (audio, signal) => {
    sessions.running()
    if (!micEnabled) throw new UserError('Enable the microphone before transcribing.')
    const { key, catalog } = requireConnection()
    if (!catalog.speech) throw new UserError('No transcription model is available to this key.')
    return transcribe(key, audio, catalog.speech, signal, recordTokens)
  })
  handle('speak', z.string().trim().min(1).max(maxSpeechLength), (text, signal) => {
    sessions.running()
    return synthesize(text, signal)
  })
  handle('stopSpeech', z.void(), () => pending.get('speak')?.abort())
}
