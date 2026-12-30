import { createRoot } from 'react-dom/client'
import { ArrowLeft, Eye, EyeOff, NotebookPen, Settings as SettingsIcon, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { connectDesktop, messageOf, useApp } from './store'
import { ErrorNotice, IconButton, Spinner } from './ui'
import { Setup } from './Setup'
import { Workspace } from './Workspace'
import { Settings } from './Settings'
import { NotesDialog } from './NotesDialog'
import { SelectionOverlay } from './SelectionOverlay'
import { enableWindowDrag } from './windowDrag'
import logo from '../../../build/icon.svg'
import { appName } from '../../shared/contract'
import type { Session } from '../../shared/contract'
import './styles.css'

function formatElapsed(milliseconds: number) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000)
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return [minutes, remainder].map((part) => String(part).padStart(2, '0')).join(':')
}

function SessionTimer({ startedAt, onEnd }: { startedAt: number; onEnd: () => void }) {
  const [now, setNow] = useState(startedAt)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const elapsed = formatElapsed(now - startedAt)
  return (
    <button type="button" className="danger end-session-button" title="End session"
      aria-label={`End session, elapsed time ${elapsed}`} onClick={onEnd}>
      {elapsed}
    </button>
  )
}

function TitleBar({ session, invisible, onEnd, audioSlot, onNotes, starting }: {
  session: Session | null
  invisible: boolean
  onEnd: () => void
  audioSlot: (element: HTMLDivElement | null) => void
  onNotes: () => void
  starting: boolean
}) {
  const { showSettings, settingsOpen, settingsSaving, openAIBusy, report } = useApp()

  return (
    <header className="title-bar">
      <div className="brand">
        <img src={logo} alt={session ? appName : ''} width="22" height="22" />
        {!session && `${appName} AI`}
      </div>
      <div className="title-bar-actions">
        {!settingsOpen && (
          <span role="status" className={`invisible-status ${invisible ? '' : 'is-off'}`}
            title={invisible ? 'Invisible is on' : 'Invisible is off'}
            aria-label={invisible ? 'Invisible is on' : 'Invisible is off'}>
            {invisible ? <EyeOff size={14} /> : <Eye size={14} />}
          </span>
        )}
        {session && (
          <>
            <div ref={audioSlot} />
            <SessionTimer key={session.id} startedAt={session.startedAt} onEnd={onEnd} />
          </>
        )}
        {!settingsOpen && (
          <IconButton title="Notes" aria-haspopup="dialog" disabled={starting} onClick={onNotes}>
            <NotebookPen size={14} />
          </IconButton>
        )}
        {settingsOpen ? (
          <IconButton title="Back from Settings" disabled={settingsSaving || openAIBusy} onClick={() => showSettings(false)}>
            <ArrowLeft size={14} />
          </IconButton>
        ) : (
          <IconButton title="Settings" onClick={() => showSettings(true)}>
            <SettingsIcon size={14} />
          </IconButton>
        )}
        <div className="window-controls">
          <IconButton title="Close window" className="close" disabled={settingsSaving}
            onClick={() => window.desktop.closeWindow().catch(report)}><X size={14} /></IconButton>
        </div>
      </div>
    </header>
  )
}

function App() {
  const { snapshot, settingsOpen, error, report } = useApp()
  const endDialog = useRef<HTMLDialogElement>(null)
  const notesReader = useRef<HTMLDivElement>(null)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [audioSlot, setAudioSlot] = useState<HTMLDivElement | null>(null)
  const [starting, setStarting] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [draftNotes, setDraftNotes] = useState('')

  useEffect(() => {
    const dialog = endDialog.current
    if (!dialog) return
    if (confirmEnd && !dialog.open) dialog.showModal()
    else if (!confirmEnd && dialog.open) dialog.close()
  }, [confirmEnd])

  if (!snapshot) {
    return <div className="grid h-full place-items-center">{error ? <ErrorNotice message={error} /> : <Spinner />}</div>
  }
  const { session } = snapshot
  async function endSession() {
    setConfirmEnd(false)
    try {
      await window.desktop.endSession()
      if (settingsOpen) await useApp.getState().showSettings(false)
    } catch (error) {
      report(error)
    }
  }

  return (
    <>
      <TitleBar session={session} invisible={snapshot.settings.protectWindow} onEnd={() => setConfirmEnd(true)} audioSlot={setAudioSlot}
        onNotes={() => setNotesOpen(true)} starting={starting} />
      {error && <div className="app-error"><ErrorNotice message={error} dismiss={() => report(null)} /></div>}
      <div className="screen" hidden={settingsOpen}>
        {session
          ? <Workspace key={session.id} snapshot={snapshot} audioSlot={audioSlot} notesReader={notesReader} />
          : <Setup savedConfig={snapshot.config} defaults={snapshot.settings}
              notes={draftNotes} starting={starting} setStarting={setStarting} />}
      </div>
      {settingsOpen && <div className="screen"><Settings snapshot={snapshot} /></div>}
      {notesOpen && <NotesDialog notes={session?.notes ?? draftNotes} readOnly={session !== null}
        onChange={setDraftNotes} onClose={() => setNotesOpen(false)} reader={notesReader} />}
      <dialog ref={endDialog} className="panel end-dialog" aria-labelledby="end-heading"
          onCancel={() => setConfirmEnd(false)}>
          <h2 id="end-heading">End this session?</h2>
          <p>Questions and answers will be cleared. Your session preferences will be kept.</p>
          <div className="flex justify-end gap-3">
            <button type="button" className="secondary" onClick={() => setConfirmEnd(false)}>Cancel</button>
            <button type="button" className="danger" onClick={() => void endSession()}>End session</button>
          </div>
      </dialog>
    </>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing desktop root.')
const view = new URLSearchParams(location.search).get('view')
if (view === 'selection') {
  document.documentElement.classList.add('selection-view')
  createRoot(root).render(<SelectionOverlay />)
} else if (view === 'restore') {
  document.documentElement.classList.add('restore-view')
  createRoot(root).render(
    <div className="restore-marker">
      <button type="button" aria-label={`Restore ${appName}`}
        title={`Restore ${appName}`}
        onClick={() => window.desktop.restoreWindow().catch((error) => window.alert(messageOf(error)))}>
        <img src={logo} alt="" width="34" height="34" draggable={false} />
      </button>
    </div>
  )
} else {
  enableWindowDrag()
  const disconnect = connectDesktop()
  if (import.meta.hot) import.meta.hot.dispose(() => disconnect?.())
  createRoot(root).render(<App />)
}
