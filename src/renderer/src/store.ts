import { create } from 'zustand'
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
    report(new Error('Desktop services are unavailable. Launch AI Interview Assistant using Electron.'))
    return
  }
  const unsubscribe = window.desktop.onSession((session) => {
    update(session ? { session, config: session.config } : { session })
  })
  const unsubscribeUsage = window.desktop.onTokenUsage((tokensUsed) => update({ tokensUsed }))
  window.desktop.snapshot().then(async (snapshot) => {
    useApp.setState({ snapshot })
    if (snapshot.openAI.status === 'checking') {
      update({ openAI: await window.desktop.openAIStatus() })
    }
  }).catch(report)
  return () => {
    unsubscribe()
    unsubscribeUsage()
  }
}
