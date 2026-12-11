import { useEffect, useRef, useState } from 'react'
import { useSheet } from '../lib/sheetGestures'
import { ACCOUNT_DELETION_WORD, canConfirmAccountDeletion, describeDeletionOutcome, type AccountDeletionPreviewEntry } from '../lib/accountDeletion'
import { browserPushEnv, disablePush, enablePush, isPushEnabled, pushControlView, pushSupport, PUSH_HELP, type PushEnv, type PushSupport } from '../lib/pushNotifications'
import './account.css'

type AccountDialogProps = {
  busy: boolean
  onClose: () => void
  onSignOut: () => void
  loadPreview: () => Promise<AccountDeletionPreviewEntry[]>
  onDelete: () => Promise<void>
  pushEnv?: PushEnv
  /** Signed-in account; push on this device follows the account that opted in. */
  userId: string
}

type PreviewState =
  | { status: 'loading' }
  | { status: 'ready'; entries: AccountDeletionPreviewEntry[] }
  | { status: 'error'; message: string }

const errorMessage = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback

export default function AccountDialog({ busy, onClose, onSignOut, loadPreview, onDelete, pushEnv, userId }: AccountDialogProps) {
  const dialogRef = useRef<HTMLElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const confirmInputRef = useRef<HTMLInputElement | null>(null)
  const onCloseRef = useRef(onClose)
  const [view, setView] = useState<'menu' | 'delete'>('menu')
  const [preview, setPreview] = useState<PreviewState>({ status: 'loading' })
  const [confirmation, setConfirmation] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [push, setPush] = useState<{ support: PushSupport; enabled: boolean; busy: boolean; error: string | null }>({ support: 'unconfigured', enabled: false, busy: false, error: null })
  const locked = busy || deleting
  onCloseRef.current = locked ? () => undefined : onClose
  useSheet(() => locked ? false : onClose(), dialogRef)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeButtonRef.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onCloseRef.current() }
    window.addEventListener('keydown', closeOnEscape)
    return () => { window.removeEventListener('keydown', closeOnEscape); if (opener?.isConnected) opener.focus() }
  }, [])

  // Read-only on open: detects support and the current subscription, never prompts.
  useEffect(() => {
    let live = true
    const env = pushEnv ?? browserPushEnv()
    const support = pushSupport(env)
    setPush((current) => ({ ...current, support }))
    void isPushEnabled(env).then((enabled) => { if (live) setPush((current) => ({ ...current, enabled })) })
    return () => { live = false }
  }, [pushEnv])

  // Called straight from the change handler: the permission prompt needs the user gesture.
  const togglePush = (wanted: boolean) => {
    if (push.busy) return
    const env = pushEnv ?? browserPushEnv()
    setPush((current) => ({ ...current, busy: true, error: null }))
    const done = wanted ? enablePush(env, userId) : disablePush(env)
    void done.then((result) => {
      setPush({
        support: pushSupport(env),
        enabled: wanted ? result.status === 'enabled' : result.status !== 'disabled',
        busy: false,
        error: result.status === 'error' ? result.message : null,
      })
    })
  }

  useEffect(() => {
    if (view !== 'delete') return
    let live = true
    setPreview({ status: 'loading' })
    loadPreview()
      .then((entries) => { if (live) setPreview({ status: 'ready', entries }) })
      .catch((error: unknown) => { if (live) setPreview({ status: 'error', message: errorMessage(error, 'No se pudo cargar qué pasará con tus planteles.') }) })
    confirmInputRef.current?.focus()
    return () => { live = false }
  }, [view, loadPreview])

  const keepFocusInDialog = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') return
    const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])]
    if (!focusable.length) return
    const first = focusable[0]
    const last = focusable.at(-1)!
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }

  const confirmDeletion = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canConfirmAccountDeletion(confirmation) || preview.status !== 'ready' || locked) return
    setDeleting(true)
    setDeleteError(null)
    try { await onDelete() } catch (error) { setDeleteError(errorMessage(error, 'No se pudo borrar la cuenta.')); setDeleting(false) }
  }

  return <div className="modal-backdrop" onMouseDown={() => { if (view === 'menu') onCloseRef.current() }}>
    <section className="result-modal account-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="account-dialog-title" aria-busy={locked} onMouseDown={(event) => event.stopPropagation()} onKeyDown={keepFocusInDialog}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading"><div><p className="eyebrow">TU CUENTA</p><h2 id="account-dialog-title">{view === 'menu' ? 'Cuenta' : 'Borrar cuenta'}</h2></div><button ref={closeButtonRef} type="button" aria-label="Cerrar ventana de cuenta" disabled={locked} onClick={onClose}>×</button></div>
      {view === 'menu' ? <div className="account-menu">
        {(() => {
          const control = pushControlView(push.support, push.enabled, push.busy)
          if (control.kind === 'hidden') return null
          if (control.kind === 'note') return <p className="account-push-note" role="note">{control.text}</p>
          return <div className="account-push">
            <label className="account-push-toggle">
              <input type="checkbox" role="switch" checked={control.checked} disabled={control.disabled || locked} aria-describedby="account-push-help" onChange={(event) => togglePush(event.target.checked)} />
              <span>Avisos en este dispositivo{push.busy ? '…' : ''}</span>
            </label>
            <p id="account-push-help" className="account-push-help">{PUSH_HELP}</p>
            {push.error && <p className="detail-error" role="alert">{push.error}</p>}
          </div>
        })()}
        <button type="button" className="save-player" disabled={locked} onClick={onSignOut}>Cerrar sesión</button>
        <a className="account-link" href="/privacidad">Política de privacidad</a>
        <button type="button" className="account-danger" disabled={locked} onClick={() => setView('delete')}>Borrar cuenta</button>
      </div> : <form className="account-delete" onSubmit={(event) => void confirmDeletion(event)}>
        <p>Se borra tu cuenta de forma inmediata y definitiva. Esto pasará con tus planteles:</p>
        {preview.status === 'loading' ? <p className="muted" role="status">Cargando tus planteles…</p>
          : preview.status === 'error' ? <p className="detail-error" role="alert">{preview.message}</p>
          : preview.entries.length === 0 ? <p className="muted">No tenés planteles propios ni compartidos.</p>
          : <ul className="account-delete-list">{preview.entries.map((entry) => <li key={entry.rosterId} className={`account-delete-${entry.outcome}`}><strong>{entry.rosterName}</strong><span>{describeDeletionOutcome(entry)}</span></li>)}</ul>}
        <label className="account-delete-confirm"><span>Para confirmar, escribí <strong>{ACCOUNT_DELETION_WORD}</strong></span>
          <input ref={confirmInputRef} type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={confirmation} disabled={locked} onChange={(event) => setConfirmation(event.target.value)} />
        </label>
        {deleteError && <p className="detail-error" role="alert">{deleteError}</p>}
        <div className="account-delete-actions">
          <button type="button" className="account-secondary" disabled={locked} onClick={() => { setView('menu'); setConfirmation(''); setDeleteError(null) }}>Volver</button>
          <button type="submit" className="account-danger" disabled={locked || preview.status !== 'ready' || !canConfirmAccountDeletion(confirmation)}>{deleting ? 'Borrando…' : 'Borrar mi cuenta'}</button>
        </div>
      </form>}
    </section>
  </div>
}
