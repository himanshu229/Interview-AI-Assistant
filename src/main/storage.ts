import { app, safeStorage } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { defaultScreenshotShortcuts, defaultShortcuts, defaultWindowOpacity } from '../shared/contract'
import type { Preferences } from '../shared/contract'
import { apiKeySchema, preferencesSchema, shortcutVersion, UserError } from './validation'

const preferencesPath = () => join(app.getPath('userData'), 'preferences.json')
const legacyKeyPath = () => join(app.getPath('userData'), 'openai.bin')
const keyPath = () => process.platform === 'darwin'
  ? join(app.getPath('userData'), 'openai-enclave.bin') : legacyKeyPath()
const run = promisify(execFile)

export function useExistingProfile() {
  // Keep the original Chromium profile and encrypted storage together on upgrade.
  const appData = app.getPath('appData')
  for (const previousName of ['AI Interview Assistant', 'Nexora AI']) {
    const previousProfile = join(appData, previousName)
    if (statSync(previousProfile, { throwIfNoEntry: false })?.isDirectory()) {
      app.setPath('userData', previousProfile)
      break
    }
  }
}

function writeAtomic(path: string, contents: string | Buffer) {
  const pending = `${path}.new`
  try {
    writeFileSync(pending, contents, { mode: 0o600 })
    renameSync(pending, path)
  } catch (error) {
    throw new UserError('Could not save local settings. Check disk space and permissions.', { cause: error })
  }
}

// v1.3.0 and v1.3.1 saved uploaded answer PDFs as text here; the feature was removed, so the copy is deleted.
export function removeRetiredAnswers() {
  try {
    rmSync(join(app.getPath('userData'), 'answers.json'), { force: true })
  } catch (error) {
    console.warn('Could not remove retired answers file:', error instanceof Error ? error.name : 'unknown')
  }
}

export function loadPreferences(): Preferences {
  if (!existsSync(preferencesPath())) {
    return {
      config: null,
      settings: {
        model: '', reasoningEffort: 'auto', speechModel: '', style: 'Script + bullets', protectWindow: true,
        windowOpacity: defaultWindowOpacity, natural: true, microphoneDevice: '', systemAudioSource: 'default',
        shortcuts: { ...defaultShortcuts }, screenshotShortcuts: { ...defaultScreenshotShortcuts }
      }
    }
  }
  try {
    return preferencesSchema.parse(JSON.parse(readFileSync(preferencesPath(), 'utf8')))
  } catch (error) {
    throw new UserError(`Cannot read settings. Repair or move ${preferencesPath()} and restart.`, { cause: error })
  }
}

export function savePreferences(preferences: Preferences) {
  writeAtomic(preferencesPath(), JSON.stringify({ ...preferences, shortcutVersion }))
}

export function hasLegacyMacKey() {
  return process.platform === 'darwin' && existsSync(legacyKeyPath())
}

export function removeKey() {
  try {
    rmSync(keyPath(), { force: true })
  } catch (error) {
    throw new UserError('Could not remove the stored key. Check file permissions.', { cause: error })
  }
}

async function requireWindowsEncryption() {
  if (process.platform !== 'win32' || !await safeStorage.isAsyncEncryptionAvailable()) {
    throw new UserError('Secure storage is unavailable. Unlock your OS account and try again.')
  }
}

async function useEnclave(command: 'seal' | 'open', input: Buffer | string, signal: AbortSignal) {
  const helper = app.isPackaged
    ? join(process.resourcesPath, 'key-vault')
    : join(app.getAppPath(), 'build/key-vault')
  const task = run(helper, [command], { encoding: 'buffer', timeout: 10_000, maxBuffer: 8192, signal })
  task.child.stdin?.on('error', () => task.child.kill())
  task.child.stdin?.end(input)
  try {
    return (await task).stdout
  } catch (error) {
    if (signal.aborted) throw new UserError('The request was stopped.')
    if (typeof error === 'object' && error && 'code' in error) {
      if (error.code === 2) throw new UserError('Secure Enclave is unavailable on this Mac.')
      if (error.code === 'ENOENT') throw new UserError('The Secure Enclave helper is missing. Rebuild or reinstall the app.')
    }
    throw new UserError(command === 'seal'
      ? 'Secure Enclave could not save the key. Unlock your Mac and try again.'
      : 'Secure Enclave could not unlock the key. Unlock your Mac, or delete the saved key and enter it again.')
  }
}

export async function storeKey(key: string, signal: AbortSignal) {
  try {
    const encrypted = process.platform === 'darwin'
      ? await useEnclave('seal', key, signal)
      : await encryptForWindows(key)
    signal.throwIfAborted()
    writeAtomic(keyPath(), encrypted)
  } catch (error) {
    if (error instanceof UserError) throw error
    throw new UserError('The OS could not protect this key. Nothing was saved.', { cause: error })
  }
}

async function encryptForWindows(key: string) {
  await requireWindowsEncryption()
  return safeStorage.encryptStringAsync(key)
}

export async function readKey(signal: AbortSignal): Promise<string | null> {
  if (!existsSync(keyPath())) return null
  try {
    const encrypted = readFileSync(keyPath())
    if (process.platform === 'darwin') {
      return apiKeySchema.parse((await useEnclave('open', encrypted, signal)).toString('utf8'))
    }
    await requireWindowsEncryption()
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted)
    const key = apiKeySchema.parse(result)
    if (shouldReEncrypt) await storeKey(key, signal)
    return key
  } catch (error) {
    if (error instanceof UserError) throw error
    throw new UserError('Cannot unlock the API key. Delete the saved key and enter it again.', { cause: error })
  }
}
