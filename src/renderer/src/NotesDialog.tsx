import { useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { Bold } from 'lucide-react'
import { maxNotesLength } from '../../shared/contract'
import { ErrorNotice, IconButton } from './ui'

export function NotesDialog({ notes, readOnly, onChange, onClose, reader }: {
  notes: string
  readOnly: boolean
  onChange: (notes: string) => void
  onClose: () => void
  reader: RefObject<HTMLDivElement | null>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const panel = dialog.current
    if (panel && !panel.open) {
      panel.showModal()
      const field = editor.current ?? reader.current
      field?.focus()
    }
  }, [reader])

  function makeBold() {
    const field = editor.current
    if (!field) return
    const { selectionStart, selectionEnd } = field
    const selectedText = field.value.slice(selectionStart, selectionEnd)
    if (!selectedText.trim()) {
      setError('Select the text you want to make bold.')
      field.focus()
      return
    }
    if (notes.length + 4 > maxNotesLength) {
      setError('Free up 4 characters to add bold formatting.')
      return
    }
    field.setRangeText(`**${selectedText}**`, selectionStart, selectionEnd, 'end')
    onChange(field.value)
    setError('')
    field.focus()
  }

  return (
    <dialog ref={dialog} className="panel notes-dialog" aria-labelledby="notes-heading" onClose={onClose}>
      <div className="notes-layout">
        <h2 id="notes-heading">Notes</h2>
        {readOnly ? (
          <div className="notes-reader" ref={reader} tabIndex={0} aria-label="Read-only notes">
            {notes ? notes.split(/\*\*([\s\S]+?)\*\*/).map((text, index) =>
              index % 2 ? <strong key={index}>{text}</strong> : text) : 'No notes for this session.'}
          </div>
        ) : (
          <>
            <p className="help" id="notes-help">Local only. Select text and click Bold to format it with **markers**.</p>
            <div className="notes-toolbar">
              <IconButton title="Bold selected text" onClick={makeBold}><Bold size={16} /></IconButton>
              <span className="help">{notes.length.toLocaleString()} / {maxNotesLength.toLocaleString()}</span>
            </div>
            <textarea ref={editor} className="notes-editor" aria-label="Edit notes"
              aria-describedby="notes-help" maxLength={maxNotesLength} value={notes}
              onChange={(event) => {
                onChange(event.target.value)
                setError('')
              }} />
            <ErrorNotice message={error} dismiss={() => setError('')} />
          </>
        )}
        <div className="notes-footer">
          <button type="button" className="secondary" onClick={() => dialog.current?.close()}>Close</button>
        </div>
      </div>
    </dialog>
  )
}
