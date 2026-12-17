import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { Commands, Desktop, Reply } from '../shared/contract'

function command<K extends keyof Commands>(channel: K) {
  return async (payload: Commands[K][0]): Promise<Commands[K][1]> => {
    const reply: Reply<Commands[K][1]> = await ipcRenderer.invoke(channel, payload)
    if (!reply.ok) throw new Error(reply.error)
    return reply.value
  }
}

function subscribe<T>(channel: string, listener: (payload: T) => void) {
  const handler = (_event: IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const desktop: Desktop = {
  snapshot: command('snapshot'),
  setSettingsOpen: command('setSettingsOpen'),
  saveSettings: command('saveSettings'),
  openAIStatus: command('openAIStatus'),
  manageOpenAI: command('manageOpenAI'),
  startSession: command('startSession'),
  controlSession: command('controlSession'),
  ask: command('ask'),
  microphone: command('microphone'),
  transcribe: command('transcribe'),
  speak: command('speak'),
  stopSpeech: command('stopSpeech'),
  closeWindow: command('closeWindow'),
  onSession: (listener) => subscribe('sessionChanged', listener),
  onTokenUsage: (listener) => subscribe('tokenUsageChanged', listener),
  onDelta: (listener) => subscribe('answerDelta', listener)
}

contextBridge.exposeInMainWorld('desktop', desktop)
