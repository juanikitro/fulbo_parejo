import { useId, useState, type FormEvent } from 'react'
import './guest.css'
import { RosterDialog } from './RosterNameEditor'
import { useConfirm } from './ConfirmSheet'

export type LoginReason = 'result' | 'share' | 'roster' | 'save'

const gateCopy: Record<LoginReason, { eyebrow: string; title: string; why: string }> = {
  result: { eyebrow: 'GUARDAR RESULTADO', title: 'Para cargar el resultado, entrá con Google', why: 'El resultado mueve las medias de todos y queda en el historial. Eso vive en tu cuenta, no en este navegador.' },
  share: { eyebrow: 'COMPARTIR PLANTEL', title: 'Para sumar a otro DT, entrá con Google', why: 'Las invitaciones dan acceso a un plantel guardado en una cuenta. El de prueba sólo existe en este navegador.' },
  roster: { eyebrow: 'MÁS PLANTELES', title: 'Para tener más de un plantel, entrá con Google', why: 'Con cuenta podés llevar un plantel por grupo y pasar de uno a otro.' },
  save: { eyebrow: 'GUARDAR PLANTEL', title: 'Guardá tu plantel en tu cuenta', why: 'Así no se pierde si borrás el navegador y lo abrís desde cualquier celular.' },
}

export function GuestBanner({ playerCount, onSave, onExit }: { playerCount: number; onSave: () => void; onExit: () => void }) {
  return <section className="guest-banner" aria-label="Modo prueba">
    <p><span className="guest-badge">Sin guardar</span><span>Plantel de prueba · {playerCount === 1 ? '1 jugador' : `${playerCount} jugadores`} en este navegador</span></p>
    <div className="guest-banner-actions">
      <button type="button" className="guest-save" onClick={onSave}>Guardar en mi cuenta</button>
      <button type="button" className="guest-exit" onClick={onExit}>Salir del modo prueba</button>
    </div>
  </section>
}

export function GuestQuickStart({ saving, onAddNames, onLoadSample }: { saving: boolean; onAddNames: (text: string) => Promise<number>; onLoadSample: () => void }) {
  const inputId = useId()
  const hintId = useId()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const added = await onAddNames(text)
    if (added) { setText(''); setError(null) } else setError('Escribí al menos un nombre nuevo.')
  }
  return <section className="panel guest-quickstart">
    <p className="eyebrow">ARRANCÁ TU PLANTEL</p>
    <h2>¿Quiénes juegan con vos?</h2>
    <form onSubmit={(event) => void submit(event)}>
      <label className="field-label" htmlFor={inputId}>Nombres, uno por línea o separados por coma</label>
      <textarea id={inputId} rows={5} value={text} aria-describedby={hintId} aria-invalid={error ? true : undefined} placeholder={'Juani\nTomi\nFede'} onChange={(event) => setText(event.target.value)} />
      <p id={hintId} className={error ? 'detail-error' : 'muted'} role={error ? 'alert' : undefined}>{error ?? 'Todos arrancan con la misma media. Después ajustás cada uno desde Plantel.'}</p>
      <button type="submit" className="save-player" disabled={saving || !text.trim()}>Agregar jugadores</button>
    </form>
    <button type="button" className="cancel-button guest-sample" disabled={saving} onClick={onLoadSample}>Usar un plantel de ejemplo</button>
  </section>
}

export function LoginGateDialog({ reason, playerCount, onLogin, onClose }: { reason: LoginReason; playerCount: number; onLogin: () => void; onClose: () => void }) {
  const titleId = useId()
  const copy = gateCopy[reason]
  return <RosterDialog labelledBy={titleId} onCancel={onClose} className="login-gate">
    <div className="form-heading"><div><p className="eyebrow">{copy.eyebrow}</p><h2 id={titleId}>{copy.title}</h2></div><button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
    <p className="login-gate-why">{copy.why}</p>
    <ul className="login-gate-keeps" aria-label="Qué se guarda">
      <li>{playerCount === 1 ? 'Tu jugador' : `Tus ${playerCount} jugadores`}, con su media inicial</li>
      <li>Puestos, íconos y colores</li>
      <li>Nada se borra de este navegador hasta que quede guardado</li>
    </ul>
    <button type="button" className="google-login" data-roster-initial-focus onClick={onLogin}><span aria-hidden="true">G</span>Continuar con Google <b aria-hidden="true">→</b></button>
    <button type="button" className="cancel-button" onClick={onClose}>Seguir probando</button>
  </RosterDialog>
}

export type GuestImportState =
  | { step: 'checking' | 'importing' }
  | { step: 'ask' }
  | { step: 'failed'; error: string }

export function GuestImportScreen({ state, playerCount, onImport, onDiscard, onLater, onRetry }: {
  state: GuestImportState
  playerCount: number
  onImport: () => void
  onDiscard: () => void
  onLater: () => void
  onRetry: () => void
}) {
  const players = playerCount === 1 ? '1 jugador' : `${playerCount} jugadores`
  const { confirm, confirmSheet } = useConfirm()
  const discard = async () => {
    const accepted = await confirm({ title: `¿Borrar el plantel de prueba (${players})?`, description: 'Se borra sólo de este navegador. No se puede deshacer.', confirmLabel: 'Borrar plantel de prueba', destructive: true })
    if (accepted) onDiscard()
  }
  return <section className="panel guest-import" aria-live="polite">
    {confirmSheet}
    <p className="eyebrow">TU PLANTEL DE PRUEBA</p>
    {state.step === 'ask' ? <>
      <h2>¿Guardamos tu plantel de prueba?</h2>
      <p className="muted">Ya tenés planteles en tu cuenta. El de prueba ({players}) se guarda como un plantel nuevo; los otros no cambian.</p>
      <div className="guest-import-actions">
        <button type="button" className="save-player" onClick={onImport}>Guardar como plantel nuevo</button>
        <button type="button" className="cancel-button" onClick={onLater}>Ahora no</button>
        <button type="button" className="cancel-button guest-discard" onClick={() => void discard()}>Descartar plantel de prueba</button>
      </div>
    </> : state.step === 'failed' ? <>
      <h2>No pudimos guardar tu plantel</h2>
      <p className="detail-error" role="alert">{state.error}</p>
      <p className="muted">Tus {players} siguen en este navegador. Reintentar no duplica nada.</p>
      <div className="guest-import-actions">
        <button type="button" className="save-player" onClick={onRetry}>Reintentar</button>
        <button type="button" className="cancel-button" onClick={onLater}>Seguir sin guardar</button>
      </div>
    </> : <>
      <h2>{state.step === 'checking' ? 'Revisando tu cuenta…' : `Guardando ${players} en tu cuenta…`}</h2>
      <p className="muted">No cierres esta pestaña.</p>
    </>}
  </section>
}
