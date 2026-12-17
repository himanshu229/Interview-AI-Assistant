import { desktopCapturer, dialog, ipcMain, systemPreferences } from 'electron'
import type { BrowserWindow } from 'electron'
import { z } from 'zod'
import type { Commands, OpenAIConnection, Preferences, Reply } from '../shared/contract'
import { answer, fetchModels, transcribe } from './openai'
import { SessionManager } from './session'
import { hasLegacyMacKey, readKey, removeKey, savePreferences, storeKey } from './storage'
import { apiKeySchema, audioSchema, questionSchema, sessionSetupSchema, settingsSchema, UserError } from './validation'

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
  let systemAudioEnabled = false
  const macOSVersion = process.platform === 'darwin' ? process.getSystemVersion().split('.').map(Number) : []
  const [macOSMajor = 0, macOSMinor = 0] = macOSVersion
  const systemAudioSupported = process.platform === 'win32' ||
    (process.platform === 'darwin' && (macOSMajor > 14 || (macOSMajor === 14 && macOSMinor >= 2)))
  const pending = new Map<string, AbortController>()
  const startupController = new AbortController()

  function connectionStatus(): OpenAIConnection {
    return openAI.status === 'connected'
      ? { status: 'connected', models: openAI.catalog.text, speechModels: openAI.catalog.speechModels }
      : openAI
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
    perform: (payload: Commands[K][0], signal: AbortSignal) => Commands[K][1] | Promise<Commands[K][1]>,
    requestKey?: (payload: Commands[K][0]) => string
  ) {
    ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<Reply<Commands[K][1]>> => {
      if (event.sender !== contents || event.senderFrame !== contents.mainFrame || !trusted()) {
        return { ok: false, error: 'This window is not allowed to perform that action.' }
      }
      if (args.length !== 1) return { ok: false, error: 'Invalid request.' }
      const input = schema.safeParse(args[0])
      if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? 'Invalid request.' }
      const key = requestKey?.(input.data) ?? channel
      if (pending.has(key)) return { ok: false, error: 'That action is already in progress.' }
      const controller = new AbortController()
      pending.set(key, controller)
      try {
        return { ok: true, value: await perform(input.data, controller.signal) }
      } catch (error) {
        if (error instanceof UserError) return { ok: false, error: error.message }
        // Provider and OS exceptions can contain credentials. Never send or log their bodies.
        console.error(`Desktop action ${channel} failed:`, error instanceof Error ? error.name : 'unknown')
        return { ok: false, error: 'The desktop action failed. Please try again.' }
      } finally {
        pending.delete(key)
      }
    })
  }

  function stopSessionWork() {
    micEnabled = false
    systemAudioEnabled = false
    for (const [key, controller] of pending) {
      if (key === 'ask' || key === 'microphone' || key === 'systemAudio' || key.startsWith('transcribe:')) {
        controller.abort()
      }
    }
  }

  const sessions = new SessionManager((session) => {
    if (!session) stopSessionWork()
    if (trusted()) contents.send('sessionChanged', session)
  })
  if (process.platform === 'darwin') {
    contents.on('before-input-event', (_event, input) => {
      // Let the workspace handle Cmd+C without overriding Chromium's normal text copy.
      contents.setIgnoreMenuShortcuts(Boolean(sessions.current()) && !settingsOpen &&
        input.meta && !input.control && !input.shift && !input.alt && input.key.toLowerCase() === 'c')
    })
  }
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

  applyWindowSettings()
  contents.session.setPermissionCheckHandler((sender, permission, _origin, details) => {
    if (sender !== contents || !trusted() || !details.isMainFrame) return false
    if (permission === 'media') return micEnabled && details.mediaType === 'audio'
    if (permission === 'display-capture') return systemAudioEnabled && !!sessions.current()
    return permission === 'clipboard-sanitized-write'
  })
  contents.session.setPermissionRequestHandler((sender, permission, callback, details) => {
    const audioOnly = 'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio'
    const allowed = permission === 'media' ? micEnabled && audioOnly
      : permission === 'display-capture' ? systemAudioEnabled && !!sessions.current()
      : permission === 'clipboard-sanitized-write'
    callback(sender === contents && trusted() && details.isMainFrame && allowed)
  })
  contents.session.setDisplayMediaRequestHandler((request, callback) => {
    if (request.frame?.url !== entry || !request.userGesture || !trusted() || !request.audioRequested ||
        !systemAudioEnabled || !sessions.current()) {
      callback(null)
      return
    }
    if (process.platform !== 'win32') {
      callback(null)
      return
    }
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        const source = sources[0]
        if (!source || !systemAudioEnabled || !sessions.current()) {
          callback(null)
          return
        }
        callback({ video: source, audio: 'loopback' })
      })
      .catch((error: unknown) => {
        console.warn('System audio source discovery failed:', error instanceof Error ? error.name : 'unknown')
        callback(null)
      })
  }, { useSystemPicker: process.platform === 'darwin' })

  handle('snapshot', z.void(), () => ({
    ...preferences, openAI: connectionStatus(), session: sessions.current(),
    systemAudioSupported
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
    if (settings.speechModel !== preferences.settings.speechModel && settings.speechModel &&
        (openAI.status !== 'connected' ||
        !openAI.catalog.speechModels.includes(settings.speechModel))) {
      throw new UserError('Choose an available transcription model in Settings.')
    }
    if (settings.speechModel !== preferences.settings.speechModel) {
      for (const [key, controller] of pending) {
        if (key.startsWith('transcribe:')) controller.abort()
      }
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
        for (const [key, controller] of pending) {
          if (key === 'ask' || key === 'microphone' || key.startsWith('transcribe:')) controller.abort()
        }
      }
    }
    return connectionStatus()
  })
  handle('startSession', sessionSetupSchema, ({ config, style, natural }) => {
    if (sessions.current()) throw new UserError('End the current session first.')
    const next = { ...preferences, config, settings: { ...preferences.settings, style, natural } }
    savePreferences(next)
    preferences = next
    sessions.start(config, style, natural)
    return next.settings
  })
  handle('endSession', z.void(), () => sessions.end())
  handle('ask', questionSchema, ({ question, requestId }, signal) => {
    const session = sessions.active()
    const { key, catalog } = requireConnection()
    if (!catalog.text.includes(preferences.settings.model)) throw new UserError('Choose an available model in Settings.')
    return answer(key, question, session.config, {
      ...preferences.settings, style: session.style, natural: session.natural
    }, signal, (text) => {
      if (!signal.aborted && trusted()) contents.send('answerDelta', { requestId, text })
    })
  })
  handle('microphone', z.boolean(), async (enabled, signal) => {
    if (!enabled) {
      pending.get('transcribe:microphone')?.abort()
      micEnabled = false
      return false
    }
    sessions.active()
    const connected = requireConnection()
    const speechModel = connected.catalog.speechModels.includes(preferences.settings.speechModel)
      ? preferences.settings.speechModel : connected.catalog.speechModels[0]
    if (!speechModel || !connected.catalog.speechModels.includes(speechModel)) {
      throw new UserError('No transcription model is available. Choose one in Settings.')
    }
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', message: 'Enable microphone dictation?',
      detail: "Microphone audio is transcribed with OpenAI while enabled. Only record with everyone's permission.",
      buttons: ['Cancel', 'Enable microphone'], cancelId: 0, defaultId: 0, signal
    })
    if (response !== 1 || signal.aborted) return false
    const allowed = process.platform === 'darwin'
      ? await systemPreferences.askForMediaAccess('microphone')
      : !['denied', 'restricted'].includes(systemPreferences.getMediaAccessStatus('microphone'))
    if (!allowed) throw new UserError('Microphone access denied. Enable it in your OS privacy settings.')
    if (signal.aborted) return false
    sessions.active()
    micEnabled = true
    return true
  })
  handle('systemAudio', z.boolean(), async (enabled, signal) => {
    if (!enabled) {
      systemAudioEnabled = false
      pending.get('transcribe:system')?.abort()
      return false
    }
    sessions.active()
    if (!systemAudioSupported) {
      throw new UserError('System audio capture is not supported on this operating system.')
    }
    const connected = requireConnection()
    if (!connected.catalog.speechModels.length) {
      throw new UserError('No transcription model is available to this key.')
    }
    signal.throwIfAborted()
    sessions.active()
    systemAudioEnabled = true
    return true
  })
  handle('transcribe', audioSchema, async ({ audio, source, requestId, timestamp, generation }, signal) => {
    sessions.active()
    if (source === 'microphone' ? !micEnabled : !systemAudioEnabled) {
      throw new UserError(`Enable ${source === 'microphone' ? 'the microphone' : 'system audio'} before transcribing.`)
    }
    const { key, catalog } = requireConnection()
    const model = catalog.speechModels.includes(preferences.settings.speechModel)
      ? preferences.settings.speechModel : catalog.speechModels[0]
    if (!model || !catalog.speechModels.includes(model)) {
      throw new UserError('Choose an available transcription model in Settings.')
    }
    return transcribe(key, audio, model, signal, (text) => {
      if (!signal.aborted && trusted()) {
        contents.send('transcriptionDelta', { requestId, source, timestamp, generation, text })
      }
    })
  }, ({ source }) => `transcribe:${source}`)
}
