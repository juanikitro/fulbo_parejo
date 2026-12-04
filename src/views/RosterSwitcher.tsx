import { useEffect, useState } from 'react'
import type { RosterSummary } from '../lib/repository'

type RosterSwitcherProps = {
  currentId: string
  rosters: RosterSummary[]
  userId: string
  disabled: boolean
  onSelect: (rosterId: string) => void
}

export default function RosterSwitcher({ currentId, rosters, userId, disabled, onSelect }: RosterSwitcherProps) {
  const [open, setOpen] = useState(false)
  const current = rosters.find((roster) => roster.id === currentId)
  const mine = rosters.filter((roster) => roster.ownerId === userId)
  const shared = rosters.filter((roster) => roster.ownerId !== userId)
  const choose = (id: string) => { setOpen(false); onSelect(id) }

  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [open])

  return <>
    <button type="button" className="roster-switcher" aria-label={`Cambiar plantel. Actual: ${current?.name ?? 'Plantel'}`} aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(true)}><span aria-hidden="true">👥</span><strong>{current?.name ?? 'Plantel'}</strong><span aria-hidden="true">⌄</span></button>
    {open ? <div className="modal-backdrop" onMouseDown={() => setOpen(false)}><section className="result-modal roster-switcher-dialog" role="dialog" aria-modal="true" aria-labelledby="roster-switcher-title" onMouseDown={(event) => event.stopPropagation()}><div className="form-heading"><div><p className="eyebrow">TUS GRUPOS</p><h2 id="roster-switcher-title">Cambiar plantel</h2></div><button type="button" aria-label="Cerrar" onClick={() => setOpen(false)}>×</button></div><RosterList title="Mis planteles" rosters={mine} currentId={currentId} onSelect={choose} /><RosterList title="Compartidos conmigo" rosters={shared} currentId={currentId} onSelect={choose} /></section></div> : null}
  </>
}

function RosterList({ title, rosters, currentId, onSelect }: { title: string; rosters: RosterSummary[]; currentId: string; onSelect: (id: string) => void }) {
  if (!rosters.length) return null
  return <section className="roster-list"><h3>{title}</h3>{rosters.map((roster) => <button type="button" className={roster.id === currentId ? 'active' : ''} aria-current={roster.id === currentId ? 'true' : undefined} autoFocus={roster.id === currentId} key={roster.id} onClick={() => onSelect(roster.id)}><span aria-hidden="true">{roster.id === currentId ? '✓' : '○'}</span><strong>{roster.name}</strong>{roster.id === currentId ? <small>Actual</small> : null}</button>)}</section>
}
