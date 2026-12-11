import { useState, type CSSProperties } from 'react'
import { positionLabel } from '../data/catalog'
import { formatStreak, type PlayerCardModel } from '../domain/playerCard'
import { sharePlayerCard, sparklinePoints } from '../lib/playerCardShare'
import '../playerCard.css'

const shareNotice = {
  shared: null,
  cancelled: null,
  downloaded: 'Descargamos la figurita y copiamos el texto.',
  copied: 'Copiamos la figurita como texto.',
} as const

const BAND_TIERS = 7

/** The figurita: band (never the number), streak, best partner and the shape of the evolution. */
export default function PlayerCard({ card, heading = 'Figurita' }: { card: PlayerCardModel; heading?: string }) {
  const [sharing, setSharing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const points = sparklinePoints(card.evolution, 240, 44)
  const share = async () => {
    if (sharing) return
    setSharing(true); setNotice(null); setError(null)
    try { setNotice(shareNotice[await sharePlayerCard(card)]) }
    catch { setError('No se pudo compartir la figurita. Probá de nuevo.') }
    finally { setSharing(false) }
  }

  return <section className="figurita-section" aria-label={heading}>
    <article className="figurita" style={{ '--card-color': card.color } as CSSProperties}>
      <header className="figurita-top">
        <span className="figurita-brand">Fulbo<em>Parejo</em></span>
        <span className="figurita-roster">{card.rosterName}</span>
      </header>
      <div className="figurita-identity">
        <span className="figurita-icon" aria-hidden="true">{card.icon}</span>
        <h3>{card.name}</h3>
        {card.position && <p>{positionLabel[card.position]}</p>}
      </div>
      <div className="figurita-band">
        <small>Nivel {card.band.range}</small>
        <strong>{card.band.label}</strong>
        <span className="figurita-pips" role="img" aria-label={`Banda ${card.band.tier + 1} de ${BAND_TIERS}`}>
          {Array.from({ length: BAND_TIERS }, (_, tier) => <i key={tier} className={tier <= card.band.tier ? 'is-on' : undefined} />)}
        </span>
      </div>
      <dl className="figurita-stats">
        <div><dt>Racha</dt><dd>{formatStreak(card.streak)}</dd></div>
        <div><dt>Mejor dupla</dt><dd>{card.partner ? `${card.partner.name} · ${card.partner.matches} juntos` : 'Todavía sin dupla'}</dd></div>
        <div><dt>Récord</dt><dd>{card.record.win}G {card.record.draw}E {card.record.loss}P</dd></div>
      </dl>
      <div className="figurita-evolution">
        <small>Evolución</small>
        {points.length ? <svg viewBox="-8 -8 256 60" role="img" aria-label={`Evolución de ${card.evolution.length} partidos`}>
          <polyline points={points.map(([x, y]) => `${x},${y}`).join(' ')} />
          <circle cx={points.at(-1)![0]} cy={points.at(-1)![1]} r="5" />
        </svg> : <p>Se dibuja con el primer partido</p>}
      </div>
    </article>
    {/* aria-disabled, not disabled: keyboard focus stays on the button while the image is built. */}
    <button type="button" className="account-link-button primary figurita-share" aria-disabled={sharing} onClick={() => void share()}>
      {sharing ? 'Armando la figurita…' : 'Compartir figurita'}
    </button>
    {notice && <p className="account-link-copy" role="status">{notice}</p>}
    {error && <p className="detail-error" role="alert">{error}</p>}
  </section>
}
