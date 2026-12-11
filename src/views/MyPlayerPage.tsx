import { useEffect, useRef, useState, type ReactNode } from 'react'
import { acceptPlayerLink, listMyPlayers, loadMyPlayerCard } from '../lib/repository'
import { browserStorage } from '../lib/rosterStartup'
import { clearPendingPlayerLink, withoutPlayerLink, type CardPerson, type MyPlayerCard, type MyPlayerSummary } from '../lib/playerLink'
import '../playerCard.css'

type Props = {
  /** A ?ficha= token waiting to be accepted by this account. */
  token: string | null
  themeControl: ReactNode
  onOpenRoster: () => void
  onLogout: () => void
  /** Slot for the shareable card (figurita) of the selected player. */
  renderCard?: (card: MyPlayerCard) => ReactNode
}

const errorText = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback
const resultText = { win: 'Ganaste', loss: 'Perdiste', draw: 'Empataste' } as const
const people = (list: CardPerson[]) => list.length ? list.map(({ name, guest }) => guest ? `${name} (invitado)` : name).join(', ') : 'Nadie'

/** "Mi ficha": what a linked account sees. Only its own player, never the rest of the roster. */
export default function MyPlayerPage({ token, themeControl, onOpenRoster, onLogout, renderCard }: Props) {
  const [players, setPlayers] = useState<MyPlayerSummary[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [card, setCard] = useState<MyPlayerCard | null>(null)
  const [cardError, setCardError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const acceptance = useRef<Promise<string | null> | null>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      // Accepting is a write that may apply despite a network error, so it runs once per page;
      // a re-run of this effect (StrictMode, token unchanged) waits for the same attempt.
      if (token && !acceptance.current) {
        acceptance.current = acceptPlayerLink(token).then((playerId) => {
          setNotice('¡Listo! Tu cuenta quedó vinculada a tu ficha. Desde "Ir a planteles" también podés armar equipos como Jugador.')
          return playerId
        }, (acceptError) => {
          setError(errorText(acceptError, 'No se pudo vincular tu ficha.'))
          return null
        }).finally(() => {
          clearPendingPlayerLink(browserStorage())
          window.history.replaceState({}, '', withoutPlayerLink(window.location.href))
        })
      }
      const linkedId = acceptance.current ? await acceptance.current : null
      try {
        const mine = await listMyPlayers()
        if (!live) return
        setPlayers(mine)
        setSelected((current) => current ?? (mine.find(({ playerId }) => playerId === linkedId) ?? mine[0])?.playerId ?? null)
      } catch (listError) {
        if (live) { setPlayers([]); setError(errorText(listError, 'No se pudieron cargar tus fichas.')) }
      }
    })()
    return () => { live = false }
  }, [token])

  useEffect(() => {
    if (!selected) return
    let live = true
    setCard(null); setCardError(null)
    loadMyPlayerCard(selected)
      .then((loaded) => { if (live) setCard(loaded) })
      .catch((loadError) => { if (live) setCardError(errorText(loadError, 'No se pudo cargar tu ficha.')) })
    return () => { live = false }
  }, [selected])

  const record = card ? card.matches.reduce((counts, match) => ({ ...counts, [match.result]: counts[match.result] + 1 }), { win: 0, draw: 0, loss: 0 }) : null

  return <main className="app-shell my-card-shell">
    <header className="topbar">
      <div className="topbar-brand"><h1>Fulbo<em>Parejo</em></h1></div>
      <div className="header-actions">
        {themeControl}
        <button type="button" className="my-card-roster-link" onClick={onOpenRoster}>Ir a planteles</button>
        <button className="logout-button" aria-label="Salir" title="Salir" onClick={onLogout}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4H5v16h9" /><path d="M11 12h9m-3-3 3 3-3 3" /></svg></button>
      </div>
    </header>
    {notice && <p className="my-card-notice" role="status">{notice}</p>}
    {error && <p className="detail-error my-card-error" role="alert">{error}</p>}
    {players === null ? <section className="panel"><p role="status">{token ? 'Vinculando tu ficha…' : 'Cargando tu ficha…'}</p></section>
      : players.length === 0 ? <section className="panel my-card-empty">
        <p className="eyebrow">MI FICHA</p>
        <h2>Todavía no tenés una ficha vinculada</h2>
        <p className="muted">Pedile a tu DT el enlace personal de tu jugador. Lo abrís con esta misma cuenta de Google y listo.</p>
      </section>
      : <>
        {players.length > 1 && <nav className="my-card-switch" aria-label="Tus fichas">{players.map((player) =>
          <button type="button" key={player.playerId} aria-pressed={player.playerId === selected} onClick={() => setSelected(player.playerId)}>
            <span aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</span>{player.playerName}<small>{player.rosterName}</small>
          </button>)}</nav>}
        {cardError ? <p className="detail-error" role="alert">{cardError}</p>
          : !card ? <section className="panel"><p role="status">Cargando tu ficha…</p></section>
          : <>
            {renderCard?.(card)}
            <section className="panel my-card-history" aria-labelledby="my-card-history-title">
              <div className="my-card-history-heading">
                <div><p className="eyebrow">{card.rosterName.toUpperCase()}</p><h2 id="my-card-history-title">Tus partidos</h2></div>
                {record && <p className="my-card-record" aria-label={`${record.win} ganados, ${record.draw} empatados, ${record.loss} perdidos`}><b>{record.win}</b>G<b>{record.draw}</b>E<b>{record.loss}</b>P</p>}
              </div>
              {card.matches.length ? <ol>{[...card.matches].reverse().map((match) => <li key={match.id} className={`my-card-match result-${match.result}`}>
                <div className="my-card-match-top">
                  <strong>{resultText[match.result]}{match.goalDifference ? ` por ${match.goalDifference}` : ''}</strong>
                  <time dateTime={match.createdAt}>{new Date(match.createdAt).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })}</time>
                </div>
                <p><span>Con</span>{people(match.teammates)}</p>
                <p><span>Contra</span>{people(match.opponents)}</p>
                {match.goals ? <p className="my-card-goals">{match.goals === 1 ? 'Hiciste 1 gol' : `Hiciste ${match.goals} goles`}</p> : null}
              </li>)}</ol> : <p className="muted">Todavía no jugaste partidos registrados.</p>}
            </section>
          </>}
      </>}
  </main>
}
