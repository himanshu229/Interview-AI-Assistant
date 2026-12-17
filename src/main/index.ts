import { app, BrowserWindow, dialog, Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { attachDesktop } from './ipc'
import { loadPreferences } from './storage'
import { UserError } from './validation'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null

function restore() {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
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
  const entry = rendererEntry()
  const preferences = loadPreferences()
  const width = 620
  const height = 580
  const icon = nativeImage.createFromPath(app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'build/icon.png'))
  const window = new BrowserWindow({
    width, minWidth: width, maxWidth: width,
    height, minHeight: height, maxHeight: height,
    resizable: false, maximizable: false, fullscreenable: false,
    frame: false, show: false, backgroundColor: '#0d0e14', icon,
    title: 'AI Interview Assistant', autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      devTools: !app.isPackaged
    }
  })
  mainWindow = window
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())
  attachDesktop(window, entry, preferences)

  const isMac = process.platform === 'darwin'
  Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }
  ]) : null)
  if (isMac) app.dock?.setIcon(icon)
  tray = new Tray(icon.resize({ width: 18, height: 18 }))
  tray.setToolTip('AI Interview Assistant')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show AI Interview Assistant', click: restore },
    { label: 'Minimize', click: () => window.minimize() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]))
  tray.on('double-click', restore)
  window.once('ready-to-show', () => window.show())
  window.once('closed', () => {
    tray?.destroy()
    tray = null
    mainWindow = null
  })
  await window.loadURL(entry)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.setAppUserModelId('com.aiinterview.assistant')
  app.on('second-instance', restore)
  app.on('activate', restore)
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(launch).catch((error: unknown) => {
    dialog.showErrorBox('Unable to start AI Interview Assistant', error instanceof UserError
      ? error.message : 'Could not load the desktop application. Rebuild or reinstall it and try again.')
    app.quit()
  })
}
