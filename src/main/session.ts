import { randomUUID } from 'node:crypto'
import type { Session, SessionConfig, Settings } from '../shared/contract'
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

  active() {
    const session = this.current()
    if (!session) throw new UserError('Start your session first.')
    return session
  }

  start(config: SessionConfig, style: Settings['style'], natural: boolean) {
    if (this.current()) throw new UserError('End the current session first.')
    this.update({ id: randomUUID(), config, style, natural, startedAt: Date.now() })
  }

  end() {
    if (!this.current()) throw new UserError('There is no active session.')
    this.update(null)
  }
}
