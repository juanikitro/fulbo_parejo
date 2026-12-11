import { useEffect, useRef, type ReactNode } from 'react'
import { performanceLevels } from '../domain/elo'
import { certaintyLabel } from '../domain/initialRating'
import { RATING_SCALE } from '../domain/elo'
import type { Player } from '../domain/types'
import type { PlayerMatchHistoryEntry } from '../lib/repository'
import { useSheet } from '../lib/sheetGestures'
import { PlayerStatistics } from './Statistics'

type PlayerDetailProps = {
  player: Player
  history: PlayerMatchHistoryEntry[]
  loading: boolean
  error: string | null
  saving: boolean
  onClose: () => void
  onReset?: () => void
  chemistryPanel?: ReactNode
  /** The shareable figurita of this player. */
  card?: ReactNode
  /** Cuenta del jugador: link this player to a Google account (managers only). */
  accountLink?: ReactNode
}

const fmt = (value: number) => value.toFixed(2)

export default function PlayerDetail({ player, history, loading, error, saving, onClose, onReset, chemistryPanel, card, accountLink }: PlayerDetailProps) {
  const closeButton = useRef<HTMLButtonElement>(null)
  const sheet = useSheet<HTMLElement>(onClose)
  useEffect(() => {
    const opener = document.activeElement
    closeButton.current?.focus()
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }
  }, [])

  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section ref={sheet} className="result-modal player-detail-modal" role="dialog" aria-modal="true" aria-labelledby="player-detail-title"
      onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => {
        if (event.key === 'Escape') { event.stopPropagation(); onClose(); return }
        if (event.key !== 'Tab') return
        const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]')
        const first = controls[0]
        const last = controls[controls.length - 1]
        if (first && last && ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last))) {
          event.preventDefault()
          const target = event.shiftKey ? last : first
          target.focus()
        }
      }}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading">
        <div><p className="eyebrow">FICHA DEL JUGADOR</p><h2 id="player-detail-title">{player.name}</h2></div>
        <button ref={closeButton} type="button" aria-label="Cerrar" onClick={onClose}>×</button>
      </div>
      <div className="player-detail-summary">
        <span style={{ backgroundColor: player.color }} aria-hidden="true">{player.icon}</span>
        <div><strong>{fmt(player.learnedRating)}{player.ratingSd !== undefined && <small className="rating-sd"> ± {fmt(player.ratingSd)}</small>}</strong><small>Media actual{player.ratingSd !== undefined ? ` · ${certaintyLabel(player.ratingSd, RATING_SCALE)}` : ''}</small></div>
        <div><strong>{fmt(player.baseRating)}</strong><small>media inicial</small></div>
      </div>
      {card}
      {onReset && <div className="player-rating-reset player-rating-reset-inline">
        <p className="muted">Iguala la media actual a la inicial sin borrar los partidos.</p>
        <button type="button" className="cancel-button" disabled={saving} onClick={onReset}>Reiniciar media aprendida</button>
      </div>}
      {!error && <PlayerStatistics history={history} loading={loading} />}
      {chemistryPanel}
      {accountLink}
      <div className="player-detail-history">
        <h3>Partidos jugados{!loading && !error ? ` (${history.length})` : ''}</h3>
        {loading ? <p className="muted" role="status">Cargando partidos…</p>
          : error ? <p className="detail-error" role="alert">{error}</p>
          : history.length ? <ol>{history.map((entry) => <li key={entry.id}>
            <div>
              <strong>{new Date(entry.createdAt).toLocaleDateString('es-AR')} · {entry.result === 'win' ? 'Ganó' : entry.result === 'loss' ? 'Perdió' : 'Empató'}</strong>
              <small>{entry.goalDifference === null ? 'Sin diferencia de goles' : `Diferencia de goles: ${entry.goalDifference}`}</small>
              {entry.goals != null && <small>Goles del jugador: {entry.goals}</small>}
            </div>
            <div className="player-match-metrics">
              <small className={`performance-badge performance-${entry.performanceRating + 2}`}>{performanceLevels.find((level) => level.value === entry.performanceRating)?.label}</small>
              {entry.ratingAfter !== null && <small>Media después: {fmt(entry.ratingAfter)}</small>}
              <small className={`rating-offset ${entry.offset > 0 ? 'positive-offset' : entry.offset < 0 ? 'negative-offset' : ''}`}>{entry.offset > 0 ? '+' : ''}{fmt(entry.offset)}</small>
            </div>
          </li>)}</ol> : <p className="muted">Todavía no jugó partidos registrados.</p>}
      </div>
    </section>
  </div>
}
