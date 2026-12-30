import { app } from 'electron'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Chromium rebuilds these. Settings, the encrypted key and Chromium's own preferences are not listed, so they survive.
const cacheFolders = [
  'Cache', 'Code Cache', 'GPUCache', 'ShaderCache', 'GrShaderCache', 'GraphiteDawnCache', 'DawnCache',
  'DawnGraphiteCache', 'DawnWebGPUCache', 'GPUPersistentCache'
]

// Must run while holding the single-instance lock and before the app is ready, so nothing has these folders open.
export function clearCachesAfterUpdate() {
  const userData = app.getPath('userData')
  const versionPath = join(userData, 'cache-version')
  try {
    if (readFileSync(versionPath, 'utf8') === app.getVersion()) return
  } catch {
    // Missing on a fresh install, or when updating from a version that did not record it.
  }
  try {
    for (const folder of cacheFolders) {
      rmSync(join(userData, folder), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
    writeFileSync(versionPath, app.getVersion())
  } catch (error) {
    // The version is not recorded, so the next launch tries again.
    console.warn('Could not clear caches after the update:', error instanceof Error ? error.name : 'unknown')
  }
}

export const launchDetails = () => ({ version: app.getVersion(), execPath: process.execPath })

// The executable to switch to when a different version was launched while this one is still running.
export function otherVersionLaunched(details: unknown): string | null {
  if (!app.isPackaged || typeof details !== 'object' || !details) return null
  const { version, execPath } = details as Partial<ReturnType<typeof launchDetails>>
  return typeof version === 'string' && typeof execPath === 'string' && version !== app.getVersion() ? execPath : null
}

// macOS activates the running app instead of starting its replaced bundle, so compare with the version on disk.
export function replacedOnDisk(): string | null {
  if (!app.isPackaged || process.platform !== 'darwin') return null
  try {
    const plist = readFileSync(join(process.resourcesPath, '../Info.plist'), 'utf8')
    const version = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1]
    return version && version !== app.getVersion() ? process.execPath : null
  } catch {
    return null
  }
}
