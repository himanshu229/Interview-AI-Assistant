import { randomUUID } from 'node:crypto'
import type { Session, SessionAction, SessionConfig } from '../shared/contract'
import { UserError } from './validation'

export class SessionManager {
  private session: Session | null = null
  private readonly onChange: (session: Session | null) => void

  constructor(onChange: (session: Session | null) => void) {
    this.onChange = onChange
  }

  private update(session: Session | null) {
    this.session = session
    this.onChange(session)
  }

  current(): Session | null {
    return this.session
  }

  running() {
    const session = this.current()
    if (session?.status !== 'running') throw new UserError('Start or resume your session first.')
    return session
  }

  start(config: SessionConfig) {
    if (this.current()) throw new UserError('End the current session first.')
    this.update({
      id: randomUUID(), config, status: 'running'
    })
  }

  control(action: SessionAction) {
    const session = this.current()
    if (!session) throw new UserError('There is no active session.')
    if (action === 'end') {
      this.update(null)
    } else if (action === 'pause' && session.status === 'running') {
      this.update({ ...session, status: 'paused' })
    } else if (action === 'resume' && session.status === 'paused') {
      this.update({ ...session, status: 'running' })
    } else {
      throw new UserError('That action is not available for this session.')
    }
  }
}
