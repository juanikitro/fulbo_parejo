import { useBackLayer } from '../lib/backStack'
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

export function RosterDialog({ labelledBy, describedBy, onCancel, className, children }: {
  labelledBy: string
  describedBy?: string
  onCancel?: () => void
  className: string
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useBackLayer(() => { onCancel?.() }, Boolean(onCancel))

  useLayoutEffect(() => {
    const element = dialog.current
    const previousFocus = document.activeElement
    element?.showModal()
    element?.querySelector<HTMLElement>('[data-roster-initial-focus]')?.focus()
    return () => {
      element?.close()
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [])

  return <dialog
    ref={dialog}
    className={`result-modal roster-native-dialog ${className}`}
    role={describedBy ? 'alertdialog' : undefined}
    aria-labelledby={labelledBy}
    aria-describedby={describedBy}
    onCancel={(event) => { event.preventDefault(); onCancel?.() }}
  >
    {children}
  </dialog>
}

export default function RosterNameEditor({ title, initialName = '', inline = false, onClose, onSave }: {
  title: string
  initialName?: string
  inline?: boolean
  onClose?: () => void
  onSave: (name: string) => Promise<void>
}) {
  const titleId = useId()
  const errorId = useId()
  const [name, setName] = useState(initialName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submission = useRef(false)
  const cancel = onClose && !saving ? onClose : undefined

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submission.current) return
    submission.current = true
    setSaving(true)
    setError(null)
    try {
      await onSave(name)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar el plantel.')
    } finally {
      submission.current = false
      setSaving(false)
    }
  }

  const form = <form onSubmit={(event) => void submit(event)}>
      <div className="form-heading">
        <div><p className="eyebrow">PLANTEL</p><h2 id={titleId}>{title}</h2></div>
        {onClose && <button type="button" aria-label="Cerrar" disabled={saving} onClick={cancel}>×</button>}
      </div>
      <label className="field-label">
        Nombre del plantel
        <input autoFocus={inline} data-roster-initial-focus autoComplete="off" autoCapitalize="sentences" enterKeyHint="done" placeholder="Ej. Fútbol de los lunes" value={name} disabled={saving}
          aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
          onChange={(event) => { setName(event.target.value); setError(null) }} />
      </label>
      {error && <p id={errorId} className="detail-error" role="alert">{error}</p>}
      <button type="submit" className="save-player" disabled={saving}>{saving ? 'Guardando…' : 'Guardar plantel'}</button>
  </form>
  if (inline) return <section className="panel roster-name-dialog" aria-labelledby={titleId}>{form}</section>
  return <RosterDialog labelledBy={titleId} onCancel={cancel} className="roster-name-dialog">{form}</RosterDialog>
}
