import { useRef, type CSSProperties } from 'react'
import { usePullToRefresh } from '../lib/pullToRefresh'
import type { HistoryEntry } from '../lib/repository'
import { useRowSwipe } from '../lib/rowSwipe'
import { RosterStatistics } from './Statistics'
import './mobile-lists.css'

type HistoryTabProps = {
  history: HistoryEntry[]
  saving: boolean
  hasMore: boolean
  loadingMore: boolean
  onEdit: (entry: HistoryEntry) => void
  onDelete: (entry: HistoryEntry) => void | Promise<void>
  onLoadMore: () => void | Promise<void>
  /** Reloads the history; enables pull to refresh when provided. */
  onRefresh?: () => Promise<void>
}

const fmt = (value: number) => value.toFixed(2)
const sortByOffset = (offsets: HistoryEntry['playerOffsets']) => [...offsets].sort((a, b) => b.offset - a.offset)

function OffsetPills({ offsets, label }: { offsets: HistoryEntry['playerOffsets']; label: string }) {
  return <div className="player-offsets" aria-label={label}>{sortByOffset(offsets).map(({ playerId, playerName, offset }) => <small className={offset > 0 ? 'positive-offset' : offset < 0 ? 'negative-offset' : ''} key={playerId}>{playerName} {offset > 0 ? '+' : ''}{fmt(offset)}</small>)}</div>
}

const guestTeamLabel = (team: 1 | 2 | null) => team === 1 ? 'Claro' : team === 2 ? 'Oscuro' : 'sin asignar'

function GuestPills({ guests }: { guests: NonNullable<HistoryEntry['guests']> }) {
  if (!guests.length) return null
  return <div className="player-offsets history-guests" aria-label="Invitados"><small>Invitados:</small>{guests.map(({ name, team, goals }, index) => <small key={`${name}-${index}`}>{name} ({guestTeamLabel(team)}){goals !== null ? ` · ${goals} ${goals === 1 ? 'gol' : 'goles'}` : ''}</small>)}</div>
}

function HistoryRow({ entry, saving, onEdit, onDelete }: { entry: HistoryEntry; saving: boolean; onEdit: HistoryTabProps['onEdit']; onDelete: HistoryTabProps['onDelete'] }) {
  const ref = useRef<HTMLLIElement>(null)
  const swipe = useRowSwipe(ref, { canStart: !saving, canEnd: !saving, onStart: () => onEdit(entry), onEnd: () => void onDelete(entry) })
  return <li className="swipe-row" ref={ref}>
    <div className="swipe-actions swipe-actions-start"><button type="button" tabIndex={-1} disabled={saving} className="swipe-action swipe-action-edit" onClick={() => { swipe.close(); onEdit(entry) }}>Editar</button></div>
    <div className="swipe-actions swipe-actions-end"><button type="button" tabIndex={-1} disabled={saving} className="swipe-action swipe-action-danger" onClick={() => { swipe.close(); void onDelete(entry) }}>Borrar</button></div>
    <div className="history-card swipe-surface"><div><span>{new Date(entry.createdAt).toLocaleDateString('es-AR')} · {entry.outcome === 'draw' ? 'Empate' : entry.outcome === 'team_one' ? 'Ganó Claro' : 'Ganó Oscuro'}{entry.goalDifference !== null ? ` · Δ ${entry.goalDifference}` : ''}</span>{entry.outcome === 'draw' ? <OffsetPills offsets={entry.playerOffsets} label="Empate" /> : <><OffsetPills offsets={entry.playerOffsets.filter(({ offset }) => offset >= 0)} label="Ganadores" /><OffsetPills offsets={entry.playerOffsets.filter(({ offset }) => offset < 0)} label="Perdedores" /></>}<GuestPills guests={entry.guests ?? []} /></div><div className="history-actions"><button disabled={saving} aria-label="Editar partido" onClick={() => onEdit(entry)}>✏️</button><button disabled={saving} aria-label="Borrar partido" onClick={() => void onDelete(entry)}>🗑️</button></div></div>
  </li>
}

export default function HistoryTab({ history, saving, hasMore, loadingMore, onEdit, onDelete, onLoadMore, onRefresh }: HistoryTabProps) {
  const pull = usePullToRefresh(onRefresh)
  return <section className="panel">{onRefresh && <div className="pull-indicator" data-status={pull.status} style={{ '--pull': `${pull.distance}px` } as CSSProperties} role="status" aria-live="polite">{pull.status !== 'idle' && <><i aria-hidden="true" /><span>{pull.status === 'refreshing' ? 'Actualizando…' : pull.status === 'ready' ? 'Soltá para actualizar' : 'Tirá para actualizar'}</span></>}</div>}<p className="eyebrow">HISTORIAL</p><h2>Últimos partidos</h2>{history.length ? <><RosterStatistics history={history} /><ol className="history">{history.map((entry) => <HistoryRow key={entry.id} entry={entry} saving={saving} onEdit={onEdit} onDelete={onDelete} />)}</ol>{hasMore && <button className="history-more-button" disabled={loadingMore} onClick={() => void onLoadMore()}>{loadingMore ? 'Cargando…' : 'Ver partidos anteriores'}</button>}</> : <p className="muted">Todavía no registraste resultados.</p>}</section>
}
