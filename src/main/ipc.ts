import { app, desktopCapturer, dialog, globalShortcut, ipcMain, screen, systemPreferences } from 'electron'
import type { BrowserWindow, NativeImage, WebPreferences } from 'electron'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import { appName, isGlobalShortcut, screenshotActions, shortcutActions } from '../shared/contract'
import type {
  Commands, GlobalShortcutAction, KeyboardShortcuts, OpenAIConnection, Preferences, Reply, ScreenshotAction,
  ScreenshotEvent, ScreenshotShortcuts, Session, ShortcutAction
} from '../shared/contract'
import { recordExchange, withPreviousExchanges } from './conversation'
import { createLatencyTrace } from './latency'
import {
  answer, checkModelAccess, chooseReasoningEffort, fetchModels, forgetOpenAIClient, isDemandingQuestion, screenshotInput,
  sessionInstructions, supportsImageInput, transcribe
} from './openai'
import type { AnswerRequest } from './openai'
import {
  captureDisplay, cropSelection, describeShortcut, overlaySettleMs, screenPermissionMessage, selectArea, toAccelerators,
  toImageURL
} from './screenshot'
import { SessionManager } from './session'
import { hasLegacyMacKey, readKey, removeKey, savePreferences, storeKey } from './storage'
import {
  apiKeySchema, audioSchema, questionSchema, screenshotRequestSchema, sessionSetupSchema, settingsSchema, UserError
} from './validation'

// Unclaimed captures are dropped quickly so screenshots never linger in memory.
const screenshotClaimMs = 30_000
const accessProbeMs = 15_000
// Answer timings are logged in development, or in a packaged app started with NEXORA_LATENCY_LOG=1.
const latencyLogging = !app.isPackaged || process.env.NEXORA_LATENCY_LOG === '1'

export interface CaptureWindows {
  overlayPreferences: WebPreferences
  // Shows the main window without taking focus from the app the user is working in.
  reveal: () => void
  bringForward: () => void
  prepareAreaSelection: () => (revealAssistant: boolean) => void
}

const openAIActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('connect'), key: apiKeySchema }),
  z.strictObject({ action: z.enum(['reconnect', 'delete']) })
])

export function attachDesktop(
  window: BrowserWindow, entry: string, initialPreferences: Preferences, captureWindows: CaptureWindows
) {
  const contents = window.webContents
  const trusted = () => !contents.isDestroyed() && contents.getURL() === entry
  let preferences = initialPreferences
  let settingsOpen = false
  type Connected = { status: 'connected'; key: string; catalog: Awaited<ReturnType<typeof fetchModels>> }
  let openAI: Exclude<OpenAIConnection, { status: 'connected' }> | Connected = { status: 'checking' }
  let micEnabled = false
  let systemAudioEnabled = false
  let systemAudioProbeUntil = 0
  let microphoneProbeUntil = 0
  const macOSVersion = process.platform === 'darwin' ? process.getSystemVersion().split('.').map(Number) : []
  const [macOSMajor = 0, macOSMinor = 0] = macOSVersion
  const systemAudioSupported = process.platform === 'win32' ||
    (process.platform === 'darwin' && (macOSMajor > 14 || (macOSMajor === 14 && macOSMinor >= 2)))
  const pending = new Map<string, AbortController>()
  const startupController = new AbortController()
  let registeredAccelerators: string[] = []
  let unavailableShortcuts: GlobalShortcutAction[] = []
  let captureController: AbortController | null = null
  let capturedScreenshot: { token: string; image: NativeImage; timer: NodeJS.Timeout } | null = null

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

  // The OS remembers each answer, so these prompts appear only the first time.
  async function requireMicrophoneAccess() {
    const allowed = process.platform === 'darwin'
      ? await systemPreferences.askForMediaAccess('microphone')
      : !['denied', 'restricted'].includes(systemPreferences.getMediaAccessStatus('microphone'))
    if (!allowed) {
      throw new UserError(`Microphone access is off. Allow ${appName} in ` + (process.platform === 'darwin'
        ? 'System Settings > Privacy & Security > Microphone' : 'Settings > Privacy & security > Microphone') +
        ', then start again.')
    }
  }

  // A session needs both audio sources, so it is refused where system audio cannot be captured.
  function requireSystemAudioSupport() {
    if (systemAudioSupported) return
    throw new UserError(process.platform === 'darwin'
      ? 'System audio capture needs macOS 14.2 or later. Update macOS, then start again.'
      : 'System audio capture is not supported on this operating system.')
  }

  async function requireCaptureAccess() {
    requireSystemAudioSupport()
    await requireMicrophoneAccess()
    if (process.platform !== 'darwin' || systemPreferences.getMediaAccessStatus('screen') === 'granted') return
    // Listing sources shows the macOS prompt the first time and adds the app to the privacy list.
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(() => [])
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') throw new UserError(screenPermissionMessage)
  }

  function discardScreenshot() {
    if (capturedScreenshot) clearTimeout(capturedScreenshot.timer)
    capturedScreenshot = null
  }

  function stopSessionWork() {
    micEnabled = false
    systemAudioEnabled = false
    captureController?.abort()
    discardScreenshot()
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
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && !input.isComposing && !captureController && trusted()) {
      const accelerator = [
        ...(input.meta ? ['Command'] : []), ...(input.control ? ['Control'] : []),
        ...(input.shift ? ['Shift'] : []), ...(input.alt ? ['Alt'] : []),
        input.key.replace(/^Arrow/, '').toUpperCase()
      ].join('+').toUpperCase()
      const pressed = (action: ShortcutAction) => toAccelerators(preferences.settings.shortcuts[action])
        .some((binding) => binding.toUpperCase() === accelerator)
      // Reached only when the OS refused the system-wide binding. Settings still receives the key for recording.
      if (pressed('enableInvisible')) {
        if (!settingsOpen) event.preventDefault()
        enableInvisible()
        return
      }
      // Take Backspace/Delete away from the focused editor when it is the Clear transcript binding.
      if (sessions.current() && !settingsOpen && pressed('clearTranscript')) {
        event.preventDefault()
        if (!input.isAutoRepeat) contents.send('shortcutEvent', 'clearTranscript')
        return
      }
    }
    if (process.platform === 'darwin') {
      // Let the workspace handle Cmd+C without overriding Chromium's normal text copy (only for a saved plain Cmd+C).
      contents.setIgnoreMenuShortcuts(Boolean(sessions.current()) && !settingsOpen &&
        ['mod+c', 'cmd+c'].includes(preferences.settings.shortcuts.focusChat) &&
        input.meta && !input.control && !input.shift && !input.alt && input.key.toLowerCase() === 'c')
    }
  })
  contents.on('did-start-loading', () => {
    stopSessionWork()
    const settingsWereOpen = settingsOpen
    settingsOpen = false
    applyWindowOpacity()
    if (settingsWereOpen) syncGlobalShortcuts()
  })
  window.on('closed', () => {
    startupController.abort()
    captureController?.abort()
    discardScreenshot()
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

  // Works on every screen without bringing the window forward. It never turns Invisible off; only Settings does.
  function enableInvisible() {
    const { settings } = preferences
    if (!trusted() || settings.protectWindow) return
    preferences = { ...preferences, settings: { ...settings, protectWindow: true } }
    applyWindowSettings()
    contents.send('settingsChanged', preferences.settings)
    try {
      savePreferences(preferences)
    } catch {
      console.warn('Could not save the Invisible setting; it applies until the app closes.')
    }
  }

  function notifyScreenshot(event: ScreenshotEvent) {
    if (trusted()) contents.send('screenshotEvent', event)
  }

  function screenshotModelError() {
    if (openAI.status !== 'connected' || !openAI.catalog.text.includes(preferences.settings.model)) {
      return 'Connect to OpenAI and choose a model in Settings.'
    }
    if (!supportsImageInput(preferences.settings.model)) {
      return `${preferences.settings.model} cannot read images. Choose a vision-capable model, such as a GPT-4o, GPT-4.1, or GPT-5 model, in Settings.`
    }
    return ''
  }

  // Captures only in response to a registered shortcut; the image stays in the main process.
  async function captureScreenshot(action: ScreenshotAction) {
    if (captureController || !trusted()) return
    const blocked = !sessions.current() ? 'Start an interview session before analyzing a screenshot.'
      : settingsOpen ? 'Close Settings before analyzing a screenshot.'
        : pending.has('ask') ? 'Wait for the current answer to finish before analyzing a screenshot.'
          : screenshotModelError()
    if (blocked) {
      captureWindows.reveal()
      notifyScreenshot({ status: 'error', message: blocked })
      return
    }
    const controller = new AbortController()
    captureController = controller
    discardScreenshot()
    const finishAreaSelection = action === 'selectArea' ? captureWindows.prepareAreaSelection() : undefined
    const reveal = () => {
      if (finishAreaSelection) finishAreaSelection(true)
      else captureWindows.reveal()
    }
    let image: NativeImage | null = null
    try {
      if (action === 'fullScreen') {
        image = await captureDisplay(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()))
      } else {
        const selection = await selectArea(
          entry, captureWindows.overlayPreferences, controller.signal, preferences.settings.protectWindow
        )
        if (selection) {
          await wait(overlaySettleMs, undefined, { signal: controller.signal })
          image = cropSelection(await captureDisplay(selection.display), selection.display, selection.rect)
        }
      }
      if (!image || controller.signal.aborted || !sessions.current()) {
        finishAreaSelection?.(false)
        return
      }
      const token = randomUUID()
      capturedScreenshot = { token, image, timer: setTimeout(discardScreenshot, screenshotClaimMs) }
      reveal()
      notifyScreenshot({ status: 'ready', token, action })
    } catch (error) {
      if (controller.signal.aborted) {
        finishAreaSelection?.(false)
        return
      }
      if (!(error instanceof UserError)) {
        console.error('Screenshot capture failed:', error instanceof Error ? error.name : 'unknown')
      }
      reveal()
      notifyScreenshot({
        status: 'error',
        message: error instanceof UserError ? error.message : 'The screenshot could not be captured. Please try again.'
      })
    } finally {
      if (captureController === controller) captureController = null
    }
  }

  function unregisterGlobalShortcuts() {
    for (const accelerator of registeredAccelerators) globalShortcut.unregister(accelerator)
    registeredAccelerators = []
  }

  // A workspace shortcut from any app brings the window forward first, as the hide/show shortcut does.
  function runWorkspaceShortcut(action: ShortcutAction) {
    if (!trusted() || settingsOpen || captureController) return
    captureWindows.bringForward()
    contents.send('shortcutEvent', action)
  }

  // Replaces this window's system-wide shortcuts and reports any the OS refused.
  function registerGlobalShortcuts(
    shortcuts: KeyboardShortcuts, screenshotShortcuts: ScreenshotShortcuts, only?: ShortcutAction
  ) {
    unregisterGlobalShortcuts()
    const bindings: [GlobalShortcutAction, string, () => void][] = [
      ...screenshotActions.map((action): [GlobalShortcutAction, string, () => void] =>
        [action, screenshotShortcuts[action], () => void captureScreenshot(action)]),
      // Plain Ctrl/Cmd bindings left by an old release stay app-only so copy and editing keep working elsewhere.
      ...shortcutActions.filter((action) => isGlobalShortcut(action, shortcuts[action]))
        .map((action): [GlobalShortcutAction, string, () => void] =>
          [action, shortcuts[action], action === 'enableInvisible' ? enableInvisible : () => runWorkspaceShortcut(action)])
    ]
    const unavailable: GlobalShortcutAction[] = []
    for (const [action, shortcut, run] of bindings) {
      if (only && action !== only) continue
      let registeredAny = false
      for (const accelerator of toAccelerators(shortcut)) {
        let registered = false
        try {
          registered = globalShortcut.register(accelerator, run)
        } catch {
          registered = false
        }
        if (registered) registeredAccelerators.push(accelerator)
        registeredAny ||= registered
      }
      if (!registeredAny) unavailable.push(action)
    }
    return unavailable
  }

  unavailableShortcuts = registerGlobalShortcuts(preferences.settings.shortcuts, preferences.settings.screenshotShortcuts)
  if (unavailableShortcuts.length) {
    console.warn('Could not register global shortcuts:', unavailableShortcuts.join(', '))
  }
  // Settings suspends the global shortcuts so their keys can be recorded instead of triggering actions.
  // Turning Invisible on is harmless there, so it keeps working.
  function suspendGlobalShortcuts() {
    registerGlobalShortcuts(preferences.settings.shortcuts, preferences.settings.screenshotShortcuts, 'enableInvisible')
  }
  function syncGlobalShortcuts() {
    if (settingsOpen) suspendGlobalShortcuts()
    else {
      unavailableShortcuts = registerGlobalShortcuts(preferences.settings.shortcuts, preferences.settings.screenshotShortcuts)
    }
  }
  window.once('closed', unregisterGlobalShortcuts)

  // Before a session starts, Setup briefly opens the microphone and system audio to prove both work.
  const probingSystemAudio = () => !sessions.current() && Date.now() < systemAudioProbeUntil
  const systemAudioAllowed = () => probingSystemAudio() || (systemAudioEnabled && !!sessions.current())
  const microphoneAllowed = () => micEnabled || (!sessions.current() && Date.now() < microphoneProbeUntil)

  contents.session.setPermissionCheckHandler((sender, permission, _origin, details) => {
    if (sender !== contents || !trusted() || !details.isMainFrame) return false
    if (permission === 'media') return microphoneAllowed() && details.mediaType === 'audio'
    if (permission === 'display-capture') return systemAudioAllowed()
    return permission === 'clipboard-sanitized-write'
  })
  contents.session.setPermissionRequestHandler((sender, permission, callback, details) => {
    const audioOnly = 'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio'
    const allowed = permission === 'media' ? microphoneAllowed() && audioOnly
      : permission === 'display-capture' ? systemAudioAllowed()
      : permission === 'clipboard-sanitized-write'
    callback(sender === contents && trusted() && details.isMainFrame && allowed)
  })
  // Main picks the screen source and requests loopback audio, so no picker is shown. Windows needs no
  // permission; macOS 14.2+ uses a CoreAudio tap gated by the one-time System Audio Recording permission.
  contents.session.setDisplayMediaRequestHandler((request, callback) => {
    if (request.frame?.url !== entry || !trusted() || !request.audioRequested || !systemAudioSupported ||
        !systemAudioAllowed()) {
      callback(null)
      return
    }
    const probe = probingSystemAudio()
    if (probe) systemAudioProbeUntil = 0
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        const source = sources[0]
        if (!source || (!probe && (!systemAudioEnabled || !sessions.current()))) {
          callback(null)
          return
        }
        callback({ video: source, audio: 'loopback' })
      })
      .catch((error: unknown) => {
        console.warn('System audio source discovery failed:', error instanceof Error ? error.name : 'unknown')
        callback(null)
      })
  })

  handle('snapshot', z.void(), () => ({
    ...preferences, openAI: connectionStatus(), session: sessions.current(),
    systemAudioSupported, unavailableShortcuts
  }))
  handle('openAIStatus', z.void(), async () => {
    await startup
    return connectionStatus()
  })
  handle('closeWindow', z.void(), () => window.close())
  // The window follows the cursor until the renderer reports the end of a drag (see windowDrag.ts).
  let dragTimer: NodeJS.Timeout | null = null
  const stopWindowDrag = () => {
    if (dragTimer) clearInterval(dragTimer)
    dragTimer = null
  }
  for (const eventName of ['blur', 'hide', 'closed'] as const) window.on(eventName as 'blur', stopWindowDrag)
  handle('dragWindow', z.enum(['start', 'end']), (phase) => {
    stopWindowDrag()
    if (phase === 'end' || !window.isVisible()) return
    const cursor = screen.getCursorScreenPoint()
    const [windowX = 0, windowY = 0] = window.getPosition()
    const offsetX = cursor.x - windowX
    const offsetY = cursor.y - windowY
    // A lost pointerup can never leave the window following the cursor for long.
    const stopAt = Date.now() + 60_000
    dragTimer = setInterval(() => {
      if (window.isDestroyed() || Date.now() > stopAt) return stopWindowDrag()
      const point = screen.getCursorScreenPoint()
      const [x, y] = window.getPosition()
      if (point.x - offsetX !== x || point.y - offsetY !== y) window.setPosition(point.x - offsetX, point.y - offsetY)
    }, 16)
  })
  handle('setSettingsOpen', z.boolean(), (open) => {
    settingsOpen = open
    applyWindowOpacity()
    syncGlobalShortcuts()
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
    const previous = preferences.settings
    const changedActions: GlobalShortcutAction[] = [
      ...screenshotActions.filter((action) => settings.screenshotShortcuts[action] !== previous.screenshotShortcuts[action]),
      ...shortcutActions.filter((action) => settings.shortcuts[action] !== previous.shortcuts[action])
    ]
    if (changedActions.length) {
      const unavailable = registerGlobalShortcuts(settings.shortcuts, settings.screenshotShortcuts)
      const refused = changedActions.filter((action) => unavailable.includes(action))
      if (refused.length) {
        unavailableShortcuts = registerGlobalShortcuts(previous.shortcuts, previous.screenshotShortcuts)
        if (settingsOpen) suspendGlobalShortcuts()
        const shortcutsByAction: Record<GlobalShortcutAction, string> = { ...settings.shortcuts, ...settings.screenshotShortcuts }
        throw new UserError(`${refused.map((action) => describeShortcut(shortcutsByAction[action])).join(' and ')} ` +
          'is unavailable. It may be used by the system or another app.')
      }
      unavailableShortcuts = unavailable
    }
    const next = { ...preferences, settings }
    try {
      savePreferences(next)
      preferences = next
    } finally {
      if (changedActions.length) syncGlobalShortcuts()
    }
    applyWindowSettings()
    return { settings, unavailableShortcuts }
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
        forgetOpenAIClient()
        openAI = { status: 'missing', legacyMacKey: hasLegacyMacKey() }
        for (const [key, controller] of pending) {
          if (key === 'ask' || key === 'microphone' || key.startsWith('transcribe:')) controller.abort()
        }
      }
    }
    return connectionStatus()
  })
  // Setup calls this before starting: it asks for OS access (prompts only the first time) and
  // briefly allows one microphone and one system-audio probe so a session never starts without both.
  // A session starts only when OpenAI is connected, both models are usable, and the API answers right now,
  // so connection problems show on the setup screen instead of on the first question.
  async function requireOpenAIReady(signal: AbortSignal) {
    await startup
    if (openAI.status === 'failed') await reconnect(signal)
    if (openAI.status === 'checking') throw new UserError('Still connecting to OpenAI. Try again in a moment.')
    if (openAI.status === 'missing') throw new UserError('Add your OpenAI API key in Settings before starting a session.')
    if (openAI.status === 'failed') throw new UserError(`OpenAI is not connected: ${openAI.message}`)
    const { key, catalog } = openAI
    if (!catalog.text.includes(preferences.settings.model)) {
      throw new UserError('Choose an OpenAI model in Settings before starting a session.')
    }
    if (!catalog.speechModels.length) {
      throw new UserError('No transcription model is available for this OpenAI key. Check your OpenAI project access.')
    }
    try {
      await checkModelAccess(key, preferences.settings.model, signal)
    } catch (error) {
      if (error instanceof UserError) throw new UserError(`Could not reach OpenAI, so the session was not started. ${error.message}`)
      throw error
    }
  }
  handle('checkAccess', z.void(), async (_input, signal) => {
    if (sessions.current()) throw new UserError('End the current session first.')
    await requireOpenAIReady(signal)
    await requireCaptureAccess()
    microphoneProbeUntil = systemAudioProbeUntil = Date.now() + accessProbeMs
  })
  handle('startSession', sessionSetupSchema, async (setup) => {
    if (sessions.current()) throw new UserError('End the current session first.')
    if (openAI.status !== 'connected' || !openAI.catalog.text.includes(preferences.settings.model)) {
      throw new UserError('OpenAI is not connected. Check Settings, then start again.')
    }
    await requireCaptureAccess()
    microphoneProbeUntil = systemAudioProbeUntil = 0
    const { config, style, natural } = setup
    const next = { ...preferences, config, settings: { ...preferences.settings, style, natural } }
    savePreferences(next)
    preferences = next
    sessions.start(setup)
    return next.settings
  })
  handle('endSession', z.void(), () => sessions.end())
  function answerRequest(session: Session, input: AnswerRequest['input'], isScreenshot: boolean, question = '') {
    const { model, reasoningEffort } = preferences.settings
    return {
      model, input: withPreviousExchanges(session, input),
      instructions: sessionInstructions(session, isScreenshot),
      reasoningEffort: chooseReasoningEffort(model, reasoningEffort, isScreenshot || isDemandingQuestion(question)),
      cacheKey: `nexora-${session.id}`
    }
  }
  async function streamAnswerTo(
    requestId: string, kind: string, signal: AbortSignal, prepare: () => { key: string; request: AnswerRequest; session: Session; asked: string }
  ) {
    const trace = createLatencyTrace(kind, requestId, latencyLogging)
    try {
      const { key, request, session, asked } = prepare()
      const recordText = recordExchange(session, asked)
      trace.mark('prepared')
      trace.detail('model', request.model)
      trace.detail('effort', request.reasoningEffort ?? 'model-default')
      await answer(key, request, signal, (text) => {
        if (signal.aborted) return
        recordText(text)
        if (trusted()) contents.send('answerDelta', { requestId, text })
      }, trace)
      trace.finish('ok')
    } catch (error) {
      trace.finish(signal.aborted ? 'aborted' : 'error')
      throw error
    }
  }
  handle('ask', questionSchema, ({ question, asked, requestId }, signal) => streamAnswerTo(requestId, 'ask', signal, () => {
    const session = sessions.active()
    const { key, catalog } = requireConnection()
    if (!catalog.text.includes(preferences.settings.model)) throw new UserError('Choose an available model in Settings.')
    return { key, request: answerRequest(session, question, false, question), session, asked }
  }))
  handle('analyzeScreenshot', screenshotRequestSchema, ({ token, requestId }, signal) =>
    streamAnswerTo(requestId, 'screenshot', signal, () => {
      const session = sessions.active()
      const screenshot = capturedScreenshot
      if (!screenshot || screenshot.token !== token) throw new UserError('This screenshot is no longer available. Capture it again.')
      discardScreenshot()
      const modelError = screenshotModelError()
      if (modelError) throw new UserError(modelError)
      const { key } = requireConnection()
      return {
        key, request: answerRequest(session, screenshotInput(toImageURL(screenshot.image)), true), session,
        asked: 'Answer the question shown in my screenshot. (The image is no longer attached.)'
      }
    }), () => 'ask')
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
    await requireMicrophoneAccess()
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
  handle('transcribe', audioSchema, async ({ audio, source, requestId, timestamp, generation, preview }, signal) => {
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
    // Previews return their whole text at once; streaming them would mix with the clip's final deltas.
    return transcribe(key, audio, model, signal, (text) => {
      if (!preview && !signal.aborted && trusted()) {
        contents.send('transcriptionDelta', { requestId, source, timestamp, generation, text })
      }
    })
  }, ({ source }) => `transcribe:${source}`)
}
