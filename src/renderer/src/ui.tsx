import { AlertCircle, Check, ChevronDown, LoaderCircle, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

export function IconButton({ title, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { title: string }) {
  return <button type="button" title={title} aria-label={title} className={`icon-button ${className}`} {...props} />
}

export function Heading({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return <h2 className="panel-heading"><Icon size={19} />{children}</h2>
}

export function Spinner() {
  return <LoaderCircle className="animate-spin" size={17} aria-label="Working" />
}

export function ErrorNotice({ message, dismiss }: { message: string; dismiss?: () => void }) {
  if (!message) return null
  return (
    <div role="alert" className="error-notice">
      <AlertCircle size={16} /><span className="flex-1">{message}</span>
      {dismiss && <IconButton title="Dismiss" onClick={dismiss}><X size={15} /></IconButton>}
    </div>
  )
}

export function CheckBox({ checked, onChange, toggle = false }: {
  checked: boolean; onChange: () => void; toggle?: boolean
}) {
  return (
    <span className={`check-control ${toggle ? 'switch' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span>{!toggle && checked && <Check size={13} strokeWidth={3} />}</span>
    </span>
  )
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="select-wrap">
      <select {...props} />
      <ChevronDown size={15} />
    </span>
  )
}

