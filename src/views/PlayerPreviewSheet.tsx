import { useEffect, useRef } from 'react'
import type { Player } from '../domain/types'
import { useSheet } from '../lib/sheetGestures'

const fmt = (value: number) => value.toFixed(2)

export function describePlayerPreview(player: Player) {
  const positions = [player.preferredPosition, player.secondaryPosition].filter(Boolean).join(' · ')
  return {
    rating: fmt(player.learnedRating),
    uncertainty: player.ratingSd === undefined ? null : fmt(player.ratingSd),
    positions: positions || null,
  }
}

type Props = { player: Player; onClose: () => void; onOpenDetail: (player: Player) => void }

/** Quick look at a player from a long press on a callup chip; "Ver ficha" opens the full detail. */
export function PlayerPreviewSheet({ player, onClose, onOpenDetail }: Props) {
  const { rating, uncertainty, positions } = describePlayerPreview(player)
  const sheet = useSheet<HTMLElement>(onClose, undefined, { detent: 'half' })
  const detailButton = useRef<HTMLButtonElement>(null)
  useEffect(() => { detailButton.current?.focus() }, [])
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section ref={sheet} className="result-modal player-preview-sheet" role="dialog" aria-modal="true" aria-labelledby="player-preview-title"
      onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading"><div className="player-preview-heading"><span style={{ backgroundColor: player.color }}>{player.icon}</span><h2 id="player-preview-title">{player.name}</h2></div>
        <button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
      <dl className="player-preview-facts">
        <div><dt>Media</dt><dd>{rating}{uncertainty && <small className="rating-sd"> ± {uncertainty}</small>}</dd></div>
        {positions && <div><dt>Posiciones</dt><dd>{positions}</dd></div>}
      </dl>
      <button type="button" ref={detailButton} className="save-player" onClick={() => onOpenDetail(player)}>Ver ficha</button>
    </section>
  </div>
}
