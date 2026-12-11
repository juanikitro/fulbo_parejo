import type { HistoryEntry } from '../lib/repository'
import { RosterStatistics } from './Statistics'

type HistoryTabProps = {
  history: HistoryEntry[]
  saving: boolean
  hasMore: boolean
  loadingMore: boolean
  onEdit: (entry: HistoryEntry) => void
  onDelete: (entry: HistoryEntry) => void | Promise<void>
  onLoadMore: () => void | Promise<void>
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

export default function HistoryTab({ history, saving, hasMore, loadingMore, onEdit, onDelete, onLoadMore }: HistoryTabProps) {
  return <section className="panel"><p className="eyebrow">HISTORIAL</p><h2>Últimos partidos</h2>{history.length ? <><RosterStatistics history={history} /><ol className="history">{history.map((entry) => <li key={entry.id}><div><span>{new Date(entry.createdAt).toLocaleDateString('es-AR')} · {entry.outcome === 'draw' ? 'Empate' : entry.outcome === 'team_one' ? 'Ganó Claro' : 'Ganó Oscuro'}{entry.goalDifference !== null ? ` · Δ ${entry.goalDifference}` : ''}</span>{entry.outcome === 'draw' ? <OffsetPills offsets={entry.playerOffsets} label="Empate" /> : <><OffsetPills offsets={entry.playerOffsets.filter(({ offset }) => offset >= 0)} label="Ganadores" /><OffsetPills offsets={entry.playerOffsets.filter(({ offset }) => offset < 0)} label="Perdedores" /></>}<GuestPills guests={entry.guests ?? []} /></div><div className="history-actions"><button disabled={saving} aria-label="Editar partido" onClick={() => onEdit(entry)}>✏️</button><button disabled={saving} aria-label="Borrar partido" onClick={() => void onDelete(entry)}>🗑️</button></div></li>)}</ol>{hasMore && <button className="history-more-button" disabled={loadingMore} onClick={() => void onLoadMore()}>{loadingMore ? 'Cargando…' : 'Ver partidos anteriores'}</button>}</> : <p className="muted">Todavía no registraste resultados.</p>}</section>
}
