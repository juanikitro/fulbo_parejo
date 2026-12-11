import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { contactsSupported, pickContactNames } from '../lib/contactQueue'
import { positionLabel } from '../data/catalog'
import { certaintyLabel, certaintyLevel } from '../domain/initialRating'
import { RATING_SCALE } from '../domain/elo'
import { defaultSquadFilters, filterSquad, isFiltering, type SquadFilters } from '../domain/squadFilter'
import { operationalRating, positions, type Player } from '../domain/types'
import { usePullToRefresh } from '../lib/pullToRefresh'
import { useRowSwipe } from '../lib/rowSwipe'
import './mobile-lists.css'

type SquadTabProps = {
  activePlayers: Player[]
  players: Player[]
  latestOffsets: ReadonlyMap<string, number>
  onCreatePlayer: () => void
  /** Receives the names picked with the Contact Picker; the button shows only where the API exists. */
  onImportContacts?: (names: string[]) => void
  onOpenPlayerDetail: (player: Player) => void | Promise<void>
  onEditPlayer: (player: Player) => void
  onArchivePlayer: (player: Player) => void | Promise<void>
  onExport: () => void
  onAssessRatings: () => void
  /** Reloads the roster; enables pull to refresh when provided. */
  onRefresh?: () => Promise<void>
}

const lineOptions = [
  ['line:goalkeeper', 'Arqueros'],
  ['line:defence', 'Defensores'],
  ['line:midfield', 'Mediocampistas'],
  ['line:attack', 'Delanteros'],
] as const

function OffsetIndicator({ offset }: { offset: number | undefined }) {
  if (!offset) return null
  const positive = offset > 0
  return <small className={`rating-offset ${positive ? 'positive-offset' : 'negative-offset'}`} aria-label={`${positive ? 'Subió' : 'Bajó'} ${Math.abs(offset).toFixed(2)} puntos`}>{positive ? '↑' : '↓'} {positive ? '+' : ''}{offset.toFixed(2)}</small>
}

function positionsDescription(player: Player) {
  if (!player.preferredPosition) return 'Sin posición'
  const main = `${player.preferredPosition} · ${positionLabel[player.preferredPosition]}`
  return player.secondaryPosition ? `${main} / ${player.secondaryPosition}` : main
}

function SquadFilterControls({ filters, onChange }: { filters: SquadFilters; onChange: (patch: Partial<SquadFilters>) => void }) {
  const activeCount = (['position', 'certainty', 'trend', 'minRating', 'maxRating'] as const)
    .filter((key) => filters[key].trim() !== defaultSquadFilters[key]).length
  return <>
    <div className="squad-controls">
      <label className="squad-control"><span>Buscar jugador</span><input type="search" value={filters.query} onChange={(event) => onChange({ query: event.target.value })} placeholder="Nombre…" /></label>
      <label className="squad-control"><span>Ordenar por</span><select value={filters.sort} onChange={(event) => onChange({ sort: event.target.value as SquadFilters['sort'] })}>
        <option value="rating">Media</option><option value="name">Nombre</option><option value="position">Posición</option><option value="trend">Última variación</option>
      </select></label>
    </div>
    <details className="squad-filters" open={activeCount > 0 || undefined}>
      <summary>Más filtros{activeCount ? ` (${activeCount})` : ''}</summary>
      <div className="squad-filter-grid">
        <label className="squad-control"><span>Posición</span><select value={filters.position} onChange={(event) => onChange({ position: event.target.value as SquadFilters['position'] })}>
          <option value="all">Todas</option>
          <optgroup label="Línea">{lineOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</optgroup>
          <optgroup label="Posición exacta">{positions.map((position) => <option key={position} value={position}>{position} · {positionLabel[position]}</option>)}</optgroup>
          <option value="none">Sin posición</option>
        </select></label>
        <label className="squad-control"><span>Certeza</span><select value={filters.certainty} onChange={(event) => onChange({ certainty: event.target.value as SquadFilters['certainty'] })}>
          <option value="all">Todas</option><option value="high">Confiable</option><option value="mid">Ajustando</option><option value="low">Recién llegado</option><option value="unknown">Sin dato</option>
        </select></label>
        <label className="squad-control"><span>Último partido</span><select value={filters.trend} onChange={(event) => onChange({ trend: event.target.value as SquadFilters['trend'] })}>
          <option value="all">Todos</option><option value="up">Subieron</option><option value="down">Bajaron</option><option value="flat">Sin cambio</option>
        </select></label>
        <label className="squad-control"><span>Media mínima</span><input type="number" inputMode="decimal" step="any" value={filters.minRating} onChange={(event) => onChange({ minRating: event.target.value })} placeholder="—" /></label>
        <label className="squad-control"><span>Media máxima</span><input type="number" inputMode="decimal" step="any" value={filters.maxRating} onChange={(event) => onChange({ maxRating: event.target.value })} placeholder="—" /></label>
      </div>
    </details>
  </>
}

type PlayerRowProps = {
  player: Player
  scale: number
  offset: number | undefined
  onOpenPlayerDetail: SquadTabProps['onOpenPlayerDetail']
  onEditPlayer: SquadTabProps['onEditPlayer']
  onArchivePlayer: SquadTabProps['onArchivePlayer']
}

function PlayerRow({ player, scale, offset, onOpenPlayerDetail, onEditPlayer, onArchivePlayer }: PlayerRowProps) {
  const ref = useRef<HTMLDivElement>(null)
  const swipe = useRowSwipe(ref, { canStart: true, canEnd: true, onStart: () => onEditPlayer(player), onEnd: () => void onArchivePlayer(player) })
  return <div className="swipe-row" ref={ref}>
    <div className="swipe-actions swipe-actions-start"><button type="button" tabIndex={-1} className="swipe-action swipe-action-edit" onClick={() => { swipe.close(); onEditPlayer(player) }}>Editar</button></div>
    <div className="swipe-actions swipe-actions-end"><button type="button" tabIndex={-1} className="swipe-action swipe-action-danger" onClick={() => { swipe.close(); void onArchivePlayer(player) }}>Archivar</button></div>
    <article className="player-card swipe-surface"><button type="button" className="player-detail-trigger" aria-label={`Ver ficha de ${player.name}`} onClick={() => void onOpenPlayerDetail(player)}><span className="player-icon" style={{ backgroundColor: player.color }}>{player.icon}</span><span><strong>{player.name}</strong><small>{positionsDescription(player)}</small></span></button><div className="squad-rating"><b className="squad-operational-rating">{operationalRating(player).toFixed(2)}<small className="sr-only">Media</small></b>{player.ratingSd !== undefined && <span className="rating-sd">± {player.ratingSd.toFixed(2)}</span>}{player.ratingSd !== undefined && <span className={`certainty certainty-${certaintyLevel(player.ratingSd, scale)}`}><i aria-hidden="true" />{certaintyLabel(player.ratingSd, scale)}</span>}</div><OffsetIndicator offset={offset} /><div className="player-actions"><button aria-label={`Editar ${player.name}`} onClick={() => onEditPlayer(player)}>✏️</button><button aria-label={`Archivar ${player.name}`} onClick={() => void onArchivePlayer(player)}>🗃️</button></div></article>
  </div>
}

export default function SquadTab({ activePlayers, players, latestOffsets, onCreatePlayer, onImportContacts, onOpenPlayerDetail, onEditPlayer, onArchivePlayer, onExport, onAssessRatings, onRefresh }: SquadTabProps) {
  const [contactsAvailable] = useState(() => Boolean(onImportContacts) && contactsSupported())
  const pull = usePullToRefresh(onRefresh)
  const [filters, setFilters] = useState<SquadFilters>(defaultSquadFilters)
  const visiblePlayers = useMemo(() => filterSquad(activePlayers, filters, latestOffsets), [activePlayers, filters, latestOffsets])
  const filtering = isFiltering(filters)
  const clearFilters = () => setFilters((current) => ({ ...defaultSquadFilters, sort: current.sort }))

  const scale = RATING_SCALE

  return <section className="panel">{onRefresh && <div className="pull-indicator" data-status={pull.status} style={{ '--pull': `${pull.distance}px` } as CSSProperties} role="status" aria-live="polite">{pull.status !== 'idle' && <><i aria-hidden="true" /><span>{pull.status === 'refreshing' ? 'Actualizando…' : pull.status === 'ready' ? 'Soltá para actualizar' : 'Tirá para actualizar'}</span></>}</div>}<div className="panel-heading"><div><p className="eyebrow">TU PLANTEL</p><h2>{activePlayers.length} jugadores activos</h2></div><div className="panel-heading-actions"><button type="button" className="cancel-button" disabled={activePlayers.length < 3} title={activePlayers.length < 3 ? 'Hacen falta al menos 3 jugadores activos' : undefined} onClick={onAssessRatings}><span aria-hidden="true">⚖️</span>Reajustar medias</button>{contactsAvailable && <button type="button" className="cancel-button contacts-button" onClick={() => void pickContactNames().then((names) => { if (names.length) onImportContacts?.(names) })}><span aria-hidden="true">📇</span>Desde contactos</button>}<button onClick={onCreatePlayer}>+ Crear jugador</button></div></div>
    {activePlayers.length > 0 && <SquadFilterControls filters={filters} onChange={(patch) => setFilters((current) => ({ ...current, ...patch }))} />}
    {filtering && <div className="squad-filter-status"><p className="muted" aria-live="polite">Mostrando {visiblePlayers.length} de {activePlayers.length}</p><button type="button" className="cancel-button" onClick={clearFilters}>Limpiar filtros</button></div>}
    {visiblePlayers.length ? <div className="squad-grid">{visiblePlayers.map((player) => <PlayerRow key={player.id} player={player} scale={scale} offset={latestOffsets.get(player.id)} onOpenPlayerDetail={onOpenPlayerDetail} onEditPlayer={onEditPlayer} onArchivePlayer={onArchivePlayer} />)}</div>
      : filtering && <p className="muted squad-empty">Ningún jugador coincide con los filtros.</p>}
    <div className="roster-export"><p className="muted">Respaldo manual del plantel.</p><button className="export-button" onClick={onExport}>↓ Exportar JSON</button></div></section>
}
