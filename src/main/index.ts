import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, screen } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { appName } from '../shared/contract'
import { attachDesktop } from './ipc'
import { setOpenAITransport } from './openai'
import { loadPreferences, removeRetiredAnswers, useExistingProfile } from './storage'
import { clearCachesAfterUpdate, launchDetails, otherVersionLaunched, replacedOnDisk } from './upgrade'
import { UserError } from './validation'

let mainWindow: BrowserWindow | null = null
let restoreWindow: BrowserWindow | null = null
let switchToPath: string | null = null

// Snap to the nearest point on a three-position axis, then move one step and clamp to its edges.
function snapOffset(offset: number, availableSpace: number, step: number) {
  if (availableSpace <= 0) return 0
  const nearest = Math.max(0, Math.min(2, Math.round(2 * offset / availableSpace)))
  const next = Math.max(0, Math.min(2, nearest + step))
  return Math.round(availableSpace * next / 2)
}

function restore() {
  if (!mainWindow) return
  restoreWindow?.hide()
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (process.platform === 'darwin') {
    mainWindow.showInactive()
  } else {
    mainWindow.show()
    mainWindow.focus()
  }
}

// Closes this version, asking first if a session is active, then starts the other one.
function switchVersion(execPath: string) {
  restore()
  switchToPath = execPath
  mainWindow?.close()
}

function revealInactive() {
  if (!mainWindow) return
  restoreWindow?.hide()
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (!mainWindow.isVisible()) mainWindow.showInactive()
}

function rendererEntry() {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    const dev = new URL(process.env.ELECTRON_RENDERER_URL)
    if (dev.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(dev.hostname)) {
      throw new UserError('Development requires a local renderer URL.')
    }
    return dev.href
  }
  return pathToFileURL(join(__dirname, '../renderer/index.html')).href
}

async function launch() {
  // Chromium's network stack keeps OpenAI connections warm between questions (Node's pool drops them after
  // about 4 s idle) and uses the system proxy and certificate settings.
  setOpenAITransport((input, init) => net.fetch(input instanceof URL ? input.href : input, init))
  const entry = rendererEntry()
  const preferences = loadPreferences()
  removeRetiredAnswers()
  const width = 520
  const height = 480
  const icon = nativeImage.createFromPath(app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'build/icon.png'))
  const isMac = process.platform === 'darwin'
  if (isMac) app.setActivationPolicy('accessory')
  const webPreferences = {
    preload: join(__dirname, '../preload/index.js'),
    sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
    devTools: !app.isPackaged
  }
  const window = new BrowserWindow({
    width, minWidth: width, maxWidth: width,
    height, minHeight: height, maxHeight: height,
    resizable: false, maximizable: false, fullscreenable: false,
    frame: false, show: false, skipTaskbar: true, backgroundColor: '#0d0e14', icon,
    title: appName, autoHideMenuBar: true,
    webPreferences
  })
  window.setAlwaysOnTop(true, 'floating')
  if (isMac) {
    // The app already uses macOS accessory activation; Spaces should not change that policy.
    window.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true })
  } else {
    // Windows can drop topmost after hide/show, minimize or another topmost window; re-apply without focusing.
    const keepOnTop = () => {
      if (!window.isDestroyed()) window.setAlwaysOnTop(true, 'floating')
    }
    for (const eventName of ['show', 'restore', 'blur'] as const) window.on(eventName as 'show', keepOnTop)
  }
  mainWindow = window
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())
  attachDesktop(window, entry, preferences, {
    overlayPreferences: webPreferences,
    reveal: revealInactive,
    bringForward() {
      if (window.isDestroyed()) return
      restore()
      // macOS restore() shows without activating; workspace shortcuts also need keyboard focus.
      if (isMac && !window.isFocused()) {
        app.focus({ steal: true })
        window.focus()
      }
    },
    prepareAreaSelection() {
      const focused = window.isFocused()
      return (revealAssistant) => {
        if (window.isDestroyed()) return
        if (isMac && !focused && app.isActive()) {
          // Hand focus back after the selection overlay activated the app.
          const mainShown = window.isVisible() && !window.isMinimized()
          const markerShown = restoreWindow?.isVisible() ?? false
          app.hide()
          if (mainShown) window.showInactive()
          if (markerShown && !revealAssistant) restoreWindow?.showInactive()
        }
        if (revealAssistant) revealInactive()
        if (focused && window.isVisible() && !window.isMinimized()) window.focus()
      }
    }
  })
  // Registered after attachDesktop, whose close handler lets the user keep an active session.
  window.on('close', (event) => {
    if (event.defaultPrevented) switchToPath = null
  })
  // Ctrl/Cmd+Arrow is registered system-wide below, so the window can be moved while another app is focused.
  function moveWindow(horizontal: number, vertical: number) {
    if (window.isDestroyed() || !window.isVisible() || window.isMinimized()) return
    const bounds = window.getBounds()
    const { x, y, width, height } = screen.getDisplayMatching(bounds).workArea
    window.setPosition(
      x + snapOffset(bounds.x - x, width - bounds.width, horizontal),
      y + snapOffset(bounds.y - y, height - bounds.height, vertical)
    )
  }
  const arrowSteps: Record<string, [number, number]> = {
    Left: [-1, 0], Right: [1, 0], Up: [0, -1], Down: [0, 1]
  }
  const moveModifiers = isMac ? ['Command', 'Control'] : ['Control']
  const failedMoveShortcuts = new Set(moveModifiers.filter((modifier) =>
    !Object.entries(arrowSteps).map(([arrow, [horizontal, vertical]]) =>
      globalShortcut.register(`${modifier}+${arrow}`, () => moveWindow(horizontal, vertical))
    ).every(Boolean)))
  if (failedMoveShortcuts.size) {
    console.warn('Could not register global move shortcuts:', [...failedMoveShortcuts].join(', '))
  }
  // Fallback for modifiers the OS refused: still move while the assistant itself is focused.
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isComposing || input.alt || input.shift || input.control === input.meta) return
    const step = arrowSteps[input.key.replace('Arrow', '')]
    const modifier = input.meta ? 'Command' : 'Control'
    if (!input.key.startsWith('Arrow') || !step || !failedMoveShortcuts.has(modifier)) return
    event.preventDefault()
    if (!input.isAutoRepeat) moveWindow(...step)
  })

  Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }
  ]) : null)
  const markerSize = 48
  const markerURL = new URL(entry)
  markerURL.searchParams.set('view', 'restore')
  const marker = new BrowserWindow({
    width: markerSize, height: markerSize, frame: false, transparent: true, show: false,
    alwaysOnTop: true, skipTaskbar: true, resizable: false, minimizable: false, maximizable: false,
    fullscreenable: false, closable: false, icon, title: `Restore ${appName}`,
    webPreferences
  })
  restoreWindow = marker
  marker.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  marker.webContents.on('will-navigate', (event) => event.preventDefault())
  marker.webContents.on('will-attach-webview', (event) => event.preventDefault())
  ipcMain.handle('restoreWindow', (event, ...args: unknown[]) => {
    if (args.length !== 1 || args[0] !== undefined ||
        event.sender !== marker.webContents || event.senderFrame !== marker.webContents.mainFrame ||
        marker.webContents.getURL() !== markerURL.href || !marker.isVisible()) {
      return { ok: false, error: 'The restore action is not available in this window.' }
    }
    restore()
    return { ok: true, value: undefined }
  })

  window.once('ready-to-show', () => {
    if (isMac) window.showInactive()
    else window.show()
  })
  window.once('closed', () => {
    mainWindow = null
    restoreWindow = null
    ipcMain.removeHandler('restoreWindow')
    marker.destroy()
    if (switchToPath) app.relaunch({ execPath: switchToPath, args: process.argv.slice(1) })
  })
  // Show the main app even if its optional restore icon fails to load.
  const markerReady = marker.loadURL(markerURL.href).then(() => true, (error: unknown) => {
    console.error('Restore icon failed to load:', error instanceof Error ? error.name : 'unknown')
    return false
  })
  await window.loadURL(entry)
  if (!await markerReady || window.isDestroyed()) {
    if (!window.isDestroyed()) dialog.showErrorBox('Hide shortcut unavailable', 'The floating restore icon could not load.')
    return
  }

  function toggleWindow() {
    if (!window.isVisible() || window.isMinimized()) {
      restore()
      return
    }
    const { x, y, width, height } = screen.getDisplayMatching(window.getBounds()).workArea
    marker.setPosition(x + width - markerSize - 16, y + height - markerSize - 16)
    window.hide()
    marker.showInactive()
  }

  const failedShortcuts = new Set(
    (isMac ? ['Command', 'Control'] : ['Control'])
      .filter((modifier) => !globalShortcut.register(`${modifier}+Shift+H`, toggleWindow))
  )
  if (failedShortcuts.size) {
    console.warn('Could not register global hide shortcuts:', [...failedShortcuts].join(', '))
    for (const shortcutWindow of [window, marker]) {
      shortcutWindow.webContents.on('before-input-event', (event, input) => {
        const modifier = input.meta && !input.control ? 'Command' : input.control && !input.meta ? 'Control' : ''
        if (input.type !== 'keyDown' || !input.shift || input.alt || input.key.toLowerCase() !== 'h' ||
            !failedShortcuts.has(modifier)) return
        event.preventDefault()
        if (!input.isAutoRepeat) toggleWindow()
      })
    }
  }
}

useExistingProfile()
if (!app.requestSingleInstanceLock(launchDetails())) {
  app.quit()
} else {
  clearCachesAfterUpdate()
  app.setAppUserModelId('com.aiinterview.assistant')
  app.on('second-instance', (_event, _argv, _workingDirectory, details) => {
    const execPath = otherVersionLaunched(details)
    if (execPath) switchVersion(execPath)
    else restore()
  })
  app.on('activate', () => {
    const execPath = replacedOnDisk()
    if (execPath) {
      switchVersion(execPath)
      return
    }
    if (restoreWindow?.isVisible()) return
    if (process.platform === 'darwin' && (!mainWindow || mainWindow.isVisible() || mainWindow.isMinimized())) return
    restore()
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(launch).catch((error: unknown) => {
    dialog.showErrorBox(`Unable to start ${appName}`, error instanceof UserError
      ? error.message : 'Could not load the desktop application. Rebuild or reinstall it and try again.')
    app.quit()
  })
}
