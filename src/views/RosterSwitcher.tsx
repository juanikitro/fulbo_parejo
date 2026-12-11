import { useId, useState } from 'react'
import type { RosterSummary } from '../lib/repository'
import RosterNameEditor, { RosterDialog } from './RosterNameEditor'

type RosterSwitcherProps = {
  currentId: string
  rosters: RosterSummary[]
  userId: string
  disabled: boolean
  onSelect: (rosterId: string) => void
  onCreate?: (name: string) => Promise<void>
  /** Replaces the create screen (guest mode asks for a login first). */
  onCreateRequest?: () => void
  onRename?: (name: string) => Promise<void>
}

export default function RosterSwitcher({ currentId, rosters, userId, disabled, onSelect, onCreate, onCreateRequest, onRename }: RosterSwitcherProps) {
  const titleId = useId()
  const [screen, setScreen] = useState<'switch' | 'create' | 'rename' | null>(null)
  const current = rosters.find((roster) => roster.id === currentId)
  const mine = rosters.filter((roster) => roster.ownerId === userId)
  const shared = rosters.filter((roster) => roster.ownerId !== userId)
  const close = () => setScreen(null)
  const choose = (id: string) => { close(); onSelect(id) }
  const rename = current?.ownerId === userId ? onRename : undefined

  const save = (action: (name: string) => Promise<void>) => async (name: string) => {
    await action(name)
    close()
  }

  return <>
    <button type="button" className="roster-switcher" aria-label={`Cambiar plantel. Actual: ${current?.name ?? 'Plantel'}`} aria-haspopup="dialog" disabled={disabled} onClick={(event) => { event.currentTarget.focus(); setScreen('switch') }}><span aria-hidden="true">👥</span><strong>{current?.name ?? 'Plantel'}</strong><span aria-hidden="true">⌄</span></button>
    {screen === 'switch' && <RosterDialog labelledBy={titleId} onCancel={close} className="roster-switcher-dialog">
      <div className="form-heading"><div><p className="eyebrow">TUS GRUPOS</p><h2 id={titleId}>Cambiar plantel</h2></div><button type="button" aria-label="Cerrar" onClick={close}>×</button></div>
      <RosterList title="Mis planteles" rosters={mine} currentId={currentId} onSelect={choose} />
      <RosterList title="Compartidos conmigo" rosters={shared} currentId={currentId} onSelect={choose} />
      {(onCreate || rename) && <div className="modal-actions roster-lifecycle-actions">
        {onCreate && <button type="button" className="save-player" onClick={() => { if (onCreateRequest) { close(); onCreateRequest() } else setScreen('create') }}>Crear plantel</button>}
        {rename && <button type="button" className="cancel-button" onClick={() => setScreen('rename')}>Renombrar plantel</button>}
      </div>}
    </RosterDialog>}
    {screen === 'create' && onCreate && <RosterNameEditor title="Crear plantel" onClose={close} onSave={save(onCreate)} />}
    {screen === 'rename' && rename && <RosterNameEditor title="Renombrar plantel" initialName={current?.name} onClose={close} onSave={save(rename)} />}
  </>
}

export function RosterSwitchConfirm({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const titleId = useId()
  const descriptionId = useId()
  return <RosterDialog labelledBy={titleId} describedBy={descriptionId} onCancel={onCancel} className="roster-switch-confirm">
    <p className="eyebrow">CAMBIAR PLANTEL</p>
    <h2 id={titleId}>¿Descartar lo que estás preparando?</h2>
    <p id={descriptionId}>La convocatoria, los equipos y los cambios sin guardar no se conservarán.</p>
    <div className="modal-actions">
      <button data-roster-initial-focus type="button" className="cancel-button" onClick={onCancel}>Seguir editando</button>
      <button type="button" className="save-player" onClick={onConfirm}>Cambiar plantel</button>
    </div>
  </RosterDialog>
}

function RosterList({ title, rosters, currentId, onSelect }: { title: string; rosters: RosterSummary[]; currentId: string; onSelect: (id: string) => void }) {
  if (!rosters.length) return null
  return <section className="roster-list"><h3>{title}</h3>{rosters.map((roster) => <button type="button" className={roster.id === currentId ? 'active' : ''} aria-current={roster.id === currentId ? 'true' : undefined} data-roster-initial-focus={roster.id === currentId ? true : undefined} key={roster.id} onClick={() => onSelect(roster.id)}><span aria-hidden="true">{roster.id === currentId ? '✓' : '○'}</span><strong>{roster.name}</strong>{roster.id === currentId ? <small>Actual</small> : null}</button>)}</section>
}
