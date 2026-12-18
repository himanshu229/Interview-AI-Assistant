import { BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen, systemPreferences } from 'electron'
import type { Display, NativeImage, WebPreferences } from 'electron'
import { appName } from '../shared/contract'
import type { SelectionRect } from '../shared/contract'
import { selectionSchema, UserError } from './validation'

// OpenAI scales high-detail images to fit 2048 px, so larger uploads only add transfer time.
const maxImageSide = 2048
// Larger PNGs switch to high-quality JPEG, which keeps text readable at a fraction of the upload size.
const maxPngBytes = 1.5 * 1024 * 1024
const maxUploadBytes = 15 * 1024 * 1024
export const minSelectionSize = 8
// Give the OS compositor time to remove hidden assistant windows from the next frame.
export const hideSettleMs = process.platform === 'win32' ? 250 : 150

export const screenPermissionMessage = `Screen Recording permission is off. Allow ${appName} in System Settings > ` +
  'Privacy & Security > Screen & System Audio Recording, then restart the app.'

const acceleratorParts: Record<string, string> = {
  mod: 'CommandOrControl', ctrl: 'Control', cmd: 'Command', shift: 'Shift', alt: 'Alt'
}

export function toAccelerator(shortcut: string) {
  return shortcut.split('+').map((part) => acceleratorParts[part] ?? part.toUpperCase()).join('+')
}

// `mod` means Cmd or Ctrl on macOS (as the hide shortcut does), so both system-wide variants are registered.
export function toAccelerators(shortcut: string) {
  const accelerator = toAccelerator(shortcut)
  // The saved `delete` key is the Mac "delete" (Backspace) or fn+delete key, and Backspace on Windows.
  const backspace = accelerator.replace(/DELETE$/, 'Backspace')
  const keyVariants = !accelerator.endsWith('+DELETE') ? [accelerator]
    : process.platform === 'darwin' ? [accelerator, backspace] : [backspace]
  return keyVariants.flatMap((variant) => {
    if (!variant.startsWith('CommandOrControl+')) return [variant]
    const keys = variant.slice('CommandOrControl+'.length)
    return process.platform === 'darwin' ? [`Command+${keys}`, `Control+${keys}`] : [`Control+${keys}`]
  })
}

export function describeShortcut(shortcut: string) {
  return toAccelerator(shortcut)
    .replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl')
    .replace('Control', 'Ctrl').replace('Command', 'Cmd')
    .replace(/DELETE$/, process.platform === 'darwin' ? 'Delete' : 'Backspace')
}

function screenAccessDenied() {
  if (process.platform !== 'darwin') return false
  return ['denied', 'restricted'].includes(systemPreferences.getMediaAccessStatus('screen'))
}

export async function captureDisplay(display: Display): Promise<NativeImage> {
  if (screenAccessDenied()) throw new UserError(screenPermissionMessage)
  const thumbnailSize = {
    width: Math.round(display.size.width * display.scaleFactor),
    height: Math.round(display.size.height * display.scaleFactor)
  }
  let sources: Electron.DesktopCapturerSource[]
  try {
    sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize })
  } catch (error) {
    throw new UserError('The screen could not be captured. Check screen-capture permission and try again.', { cause: error })
  }
  // macOS can return a wallpaper-only image when permission is refused at the prompt.
  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    throw new UserError(screenPermissionMessage)
  }
  const source = sources.find((candidate) => candidate.display_id === String(display.id)) ??
    (sources.length === 1 ? sources[0] : undefined)
  if (!source) throw new UserError('This display could not be captured. Move the pointer to another display and try again.')
  if (source.thumbnail.isEmpty()) throw new UserError('The screen capture was empty. Check screen-capture permission and try again.')
  return source.thumbnail
}

// Selection rectangles are in display DIPs; the capture is in physical pixels.
export function cropSelection(image: NativeImage, display: Display, rect: SelectionRect) {
  const size = image.getSize()
  const scaleX = size.width / display.bounds.width
  const scaleY = size.height / display.bounds.height
  const left = Math.max(0, Math.min(size.width - 1, Math.floor(rect.x * scaleX)))
  const top = Math.max(0, Math.min(size.height - 1, Math.floor(rect.y * scaleY)))
  const right = Math.max(left + 1, Math.min(size.width, Math.ceil((rect.x + rect.width) * scaleX)))
  const bottom = Math.max(top + 1, Math.min(size.height, Math.ceil((rect.y + rect.height) * scaleY)))
  return image.crop({ x: left, y: top, width: right - left, height: bottom - top })
}

export function toImageURL(image: NativeImage) {
  const { width, height } = image.getSize()
  if (!width || !height) throw new UserError('The screenshot was empty. Capture it again.')
  const scale = Math.min(1, maxImageSide / Math.max(width, height))
  const scaled = scale < 1
    ? image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' })
    : image
  // PNG keeps code and small text sharp; JPEG is the fallback for busy, photo-like screens.
  let data = scaled.toPNG()
  let type = 'image/png'
  if (data.length > maxPngBytes) {
    data = scaled.toJPEG(90)
    type = 'image/jpeg'
  }
  if (data.length > maxUploadBytes) throw new UserError('The screenshot is too large to analyze. Select a smaller area.')
  return `data:${type};base64,${data.toString('base64')}`
}

export interface AreaSelection {
  display: Display
  rect: SelectionRect
}

// Shows one overlay per display and resolves with the dragged area, or null when cancelled.
export function selectArea(
  entry: string, webPreferences: WebPreferences, signal: AbortSignal, protectContent: boolean
): Promise<AreaSelection | null> {
  const url = new URL(entry)
  url.searchParams.set('view', 'selection')
  const overlayURL = url.href
  const overlays = new Map<number, { window: BrowserWindow; display: Display }>()
  const isMac = process.platform === 'darwin'

  return new Promise((resolve) => {
    let settled = false
    let escapeRegistered = false

    function finish(selection: AreaSelection | null) {
      if (settled) return
      settled = true
      ipcMain.removeHandler('finishSelection')
      if (escapeRegistered) globalShortcut.unregister('Escape')
      signal.removeEventListener('abort', cancel)
      screen.off('display-added', cancel)
      screen.off('display-removed', cancel)
      screen.off('display-metrics-changed', cancel)
      for (const { window } of overlays.values()) {
        if (!window.isDestroyed()) window.destroy()
      }
      resolve(selection)
    }
    function cancel() {
      finish(null)
    }

    if (signal.aborted) {
      resolve(null)
      return
    }
    ipcMain.handle('finishSelection', (event, ...args: unknown[]) => {
      const overlay = overlays.get(event.sender.id)
      if (settled || !overlay || event.senderFrame !== event.sender.mainFrame ||
          event.sender.getURL() !== overlayURL || args.length !== 1) {
        return { ok: false, error: 'Screen selection is not available in this window.' }
      }
      const input = selectionSchema.safeParse(args[0])
      if (!input.success) return { ok: false, error: 'Invalid screen selection.' }
      const rect = input.data
      if (rect && (rect.width < minSelectionSize || rect.height < minSelectionSize)) {
        return { ok: false, error: 'Drag to select a larger area.' }
      }
      finish(rect && { display: overlay.display, rect })
      return { ok: true, value: undefined }
    })
    signal.addEventListener('abort', cancel)
    screen.on('display-added', cancel)
    screen.on('display-removed', cancel)
    screen.on('display-metrics-changed', cancel)
    // Escape also works when the OS keeps keyboard focus in the previous app.
    escapeRegistered = globalShortcut.register('Escape', cancel)

    const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    for (const display of screen.getAllDisplays()) {
      const overlay = new BrowserWindow({
        ...display.bounds, frame: false, transparent: true, show: false, hasShadow: false,
        resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
        skipTaskbar: true, enableLargerThanScreen: true, acceptFirstMouse: true,
        title: 'Select screenshot area', webPreferences
      })
      // Follows the Invisible setting, like the main window; the overlay is closed before the capture is taken.
      overlay.setContentProtection(protectContent)
      overlay.setAlwaysOnTop(true, 'screen-saver')
      if (isMac) overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
      overlay.setBounds(display.bounds)
      overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      overlay.webContents.on('will-navigate', (event) => event.preventDefault())
      overlay.webContents.on('will-attach-webview', (event) => event.preventDefault())
      overlay.on('closed', cancel)
      overlays.set(overlay.webContents.id, { window: overlay, display })
      overlay.loadURL(overlayURL).then(() => {
        if (settled || overlay.isDestroyed()) return
        overlay.show()
        // The overlay under the pointer takes focus so dragging and Escape work immediately.
        if (display.id === cursorDisplay.id) overlay.focus()
      }, (error: unknown) => {
        console.error('Selection overlay failed to load:', error instanceof Error ? error.name : 'unknown')
        cancel()
      })
    }
  })
}
