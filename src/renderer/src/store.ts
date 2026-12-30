import { create } from 'zustand'
import { appName } from '../../shared/contract'
import type { Desktop, Snapshot } from '../../shared/contract'

declare global {
  interface Window {
    desktop: Desktop
  }
}

interface AppState {
  snapshot: Snapshot | null
  settingsOpen: boolean
  settingsSaving: boolean
  openAIBusy: boolean
  error: string
  update: (changes: Partial<Snapshot>) => void
  showSettings: (open: boolean) => Promise<void>
  report: (error: unknown) => void
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export const useApp = create<AppState>((set) => ({
  snapshot: null,
  settingsOpen: false,
  settingsSaving: false,
  openAIBusy: false,
  error: '',
  update: (changes) => set(({ snapshot }) => ({
    snapshot: snapshot ? { ...snapshot, ...changes } : null
  })),
  showSettings: async (settingsOpen) => {
    try {
      await window.desktop.setSettingsOpen(settingsOpen)
      set({ settingsOpen, error: '' })
    } catch (error) {
      set({ error: messageOf(error) })
    }
  },
  report: (error) => set({ error: error === null ? '' : messageOf(error) })
}))

export function connectDesktop() {
  const { update, report } = useApp.getState()
  if (!window.desktop) {
    report(new Error(`Desktop services are unavailable. Launch ${appName} using Electron.`))
    return
  }
  const unsubscribeSession = window.desktop.onSession((session) => {
    update(session ? { session, config: session.config } : { session })
  })
  const unsubscribeSettings = window.desktop.onSettings((settings) => update({ settings }))
  // The workspace shows screenshot errors during a session; otherwise use the app-level notice.
  const unsubscribeScreenshot = window.desktop.onScreenshot((event) => {
    if (event.status === 'error' && !useApp.getState().snapshot?.session) report(new Error(event.message))
  })
  window.desktop.snapshot().then(async (snapshot) => {
    useApp.setState({ snapshot })
    if (snapshot.openAI.status === 'checking') {
      update({ openAI: await window.desktop.openAIStatus() })
    }
  }).catch(report)
  return () => {
    unsubscribeSession()
    unsubscribeSettings()
    unsubscribeScreenshot()
  }
}
