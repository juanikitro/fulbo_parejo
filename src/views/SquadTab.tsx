import { useRef, useState, type CSSProperties } from 'react'
import { contactsSupported, pickContactNames } from '../lib/contactQueue'
import { positionLabel } from '../data/catalog'
import { certaintyLabel, certaintyLevel } from '../domain/initialRating'
import { inferRatingScale } from '../domain/elo'
import { operationalRating, type Player } from '../domain/types'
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

function OffsetIndicator({ offset }: { offset: number | undefined }) {
  if (!offset) return null
  const positive = offset > 0
  return <small className={`rating-offset ${positive ? 'positive-offset' : 'negative-offset'}`} aria-label={`${positive ? 'Subió' : 'Bajó'} ${Math.abs(offset).toFixed(2)} puntos`}>{positive ? '↑' : '↓'} {positive ? '+' : ''}{offset.toFixed(2)}</small>
}

type PlayerRowProps = {
  player: Player
  scale: ReturnType<typeof inferRatingScale>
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
    <article className="player-card swipe-surface"><button type="button" className="player-detail-trigger" aria-label={`Ver ficha de ${player.name}`} onClick={() => void onOpenPlayerDetail(player)}><span className="player-icon" style={{ backgroundColor: player.color }}>{player.icon}</span><span><strong>{player.name}</strong><small>{player.preferredPosition ? `${player.preferredPosition} · ${positionLabel[player.preferredPosition]}` : 'Sin posición'}</small></span></button><div className="squad-rating"><b className="squad-operational-rating">{operationalRating(player).toFixed(2)}<small className="sr-only">Media</small></b>{player.ratingSd !== undefined && <span className="rating-sd">± {player.ratingSd.toFixed(2)}</span>}{player.ratingSd !== undefined && <span className={`certainty certainty-${certaintyLevel(player.ratingSd, scale)}`}><i aria-hidden="true" />{certaintyLabel(player.ratingSd, scale)}</span>}</div><OffsetIndicator offset={offset} /><div className="player-actions"><button aria-label={`Editar ${player.name}`} onClick={() => onEditPlayer(player)}>✏️</button><button aria-label={`Archivar ${player.name}`} onClick={() => void onArchivePlayer(player)}>🗃️</button></div></article>
  </div>
}

export default function SquadTab({ activePlayers, players, latestOffsets, onCreatePlayer, onImportContacts, onOpenPlayerDetail, onEditPlayer, onArchivePlayer, onExport, onAssessRatings, onRefresh }: SquadTabProps) {
  const [contactsAvailable] = useState(() => Boolean(onImportContacts) && contactsSupported())
  const pull = usePullToRefresh(onRefresh)
  const playersByRating = [...activePlayers].sort((a, b) =>
    operationalRating(b) - operationalRating(a) || a.name.localeCompare(b.name, 'es-AR'),
  )

  const scale = inferRatingScale(activePlayers)

  return <section className="panel">{onRefresh && <div className="pull-indicator" data-status={pull.status} style={{ '--pull': `${pull.distance}px` } as CSSProperties} role="status" aria-live="polite">{pull.status !== 'idle' && <><i aria-hidden="true" /><span>{pull.status === 'refreshing' ? 'Actualizando…' : pull.status === 'ready' ? 'Soltá para actualizar' : 'Tirá para actualizar'}</span></>}</div>}<div className="panel-heading"><div><p className="eyebrow">TU PLANTEL</p><h2>{activePlayers.length} jugadores activos</h2></div><div className="panel-heading-actions"><button type="button" className="cancel-button" disabled={activePlayers.length < 3} title={activePlayers.length < 3 ? 'Hacen falta al menos 3 jugadores activos' : undefined} onClick={onAssessRatings}>⚖️ Reajustar medias</button>{contactsAvailable && <button type="button" className="cancel-button contacts-button" onClick={() => void pickContactNames().then((names) => { if (names.length) onImportContacts?.(names) })}>📇 Desde contactos</button>}<button onClick={onCreatePlayer}>+ Crear jugador</button></div></div><div className="squad-grid">{playersByRating.map((player) => <PlayerRow key={player.id} player={player} scale={scale} offset={latestOffsets.get(player.id)} onOpenPlayerDetail={onOpenPlayerDetail} onEditPlayer={onEditPlayer} onArchivePlayer={onArchivePlayer} />)}</div><div className="roster-export"><p className="muted">Respaldo manual del plantel.</p><button className="export-button" onClick={onExport}>↓ Exportar JSON</button></div></section>
}
