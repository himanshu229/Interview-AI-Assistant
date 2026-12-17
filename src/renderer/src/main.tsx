import { createRoot } from 'react-dom/client'
import { ArrowLeft, Settings as SettingsIcon, X } from 'lucide-react'
import { connectDesktop, useApp } from './store'
import { ErrorNotice, IconButton, Spinner } from './ui'
import { Setup } from './Setup'
import { Workspace } from './Workspace'
import { Settings } from './Settings'
import logo from '../../../build/icon.svg'
import type { Session } from '../../shared/contract'
import './styles.css'

function TitleBar({ session }: { session: Session | null }) {
  const { showSettings, settingsOpen, settingsSaving, openAIBusy, report } = useApp()
  return (
    <header className="title-bar">
      <div className="brand"><img src={logo} alt="" width="29" height="29" />AI Interview Assistant</div>
      {session && (
        <div className="title-context truncate">
          <strong>{session.config.company}</strong><span>/</span>{session.config.position}
        </div>
      )}
      <div className="ml-auto flex items-center gap-3">
        {settingsOpen ? (
          <IconButton title="Back from Settings" disabled={settingsSaving || openAIBusy} onClick={() => showSettings(false)}>
            <ArrowLeft size={17} />
          </IconButton>
        ) : (
          <IconButton title="Settings" onClick={() => showSettings(true)}>
            <SettingsIcon size={17} />
          </IconButton>
        )}
        <div className="window-controls">
          <IconButton title="Close window" className="close" disabled={settingsSaving}
            onClick={() => window.desktop.closeWindow().catch(report)}><X size={17} /></IconButton>
        </div>
      </div>
    </header>
  )
}

function App() {
  const { snapshot, settingsOpen, error, report } = useApp()
  if (!snapshot) {
    return <div className="grid h-full place-items-center">{error ? <ErrorNotice message={error} /> : <Spinner />}</div>
  }
  const { session } = snapshot
  return (
    <>
      <TitleBar session={session} />
      {error && <div className="app-error"><ErrorNotice message={error} dismiss={() => report(null)} /></div>}
      <div className="screen" hidden={settingsOpen}>
        {session
          ? <Workspace key={session.id} snapshot={snapshot} />
          : <Setup savedConfig={snapshot.config} defaults={snapshot.settings} />}
      </div>
      {settingsOpen && <div className="screen"><Settings snapshot={snapshot} /></div>}
    </>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing desktop root.')
const disconnect = connectDesktop()
if (import.meta.hot) import.meta.hot.dispose(() => disconnect?.())
createRoot(root).render(<App />)
