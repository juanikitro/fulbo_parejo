import { useEffect, useState } from 'react'
import { describePublicReading, formatKickoffDate, formatKickoffTime, formatMatchHeader, type PublicMatch, type PublicPlayer, type PublicTeam } from '../domain/publicMatch'
import { isGoalkeeper, type Position } from '../domain/types'
import { publicMatchApi } from '../lib/publicMatchApi'
import './publicMatch.css'

// Same field geometry as the app's board; kept local so the public bundle stays independent of App.
const pitchLayout: Record<Position, { left: number; top: number }> = {
  PO: { left: 50, top: 90 },
  DFI: { left: 18, top: 68 }, DFC: { left: 50, top: 68 }, DFD: { left: 82, top: 68 },
  MI: { left: 18, top: 46 }, MC: { left: 50, top: 46 }, MD: { left: 82, top: 46 },
  EI: { left: 18, top: 24 }, DC: { left: 50, top: 24 }, ED: { left: 82, top: 24 },
}

const playerLabel = (player: PublicPlayer) => player.guest ? `${player.name} (invitado)` : player.name

function PublicPitch({ team }: { team: PublicTeam }) {
  const players = [...team.players].sort((a, b) => Number(isGoalkeeper(b.position ?? undefined)) - Number(isGoalkeeper(a.position ?? undefined)))
  const unplaced = players.filter(({ position }) => !position)
  const place = (player: PublicPlayer) => {
    if (!player.position) {
      // Without a position the player stands in a neat grid in the middle of the field.
      const slot = unplaced.indexOf(player)
      return { left: `${25 + (slot % 3) * 25}%`, top: `${30 + Math.floor(slot / 3) * 20}%` }
    }
    const layout = pitchLayout[player.position]
    const same = players.filter((entry) => entry.position === player.position)
    const offset = (same.indexOf(player) - (same.length - 1) / 2) * 14
    return { left: `${Math.min(90, Math.max(10, layout.left + offset))}%`, top: `${layout.top}%` }
  }
  return <div className="pitch" role="img" aria-label={`Formación de ${team.name}: ${players.map((player) => player.position ? `${playerLabel(player)} (${player.position})` : playerLabel(player)).join(', ')}`}>
    <span className="centre-circle" />
    {players.map((player, index) => <div className={player.secondary ? 'pitch-player secondary-role' : 'pitch-player'} key={`${player.name}-${index}`} style={place(player)}>
      <span aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</span><small aria-hidden="true">{player.name}</small>
    </div>)}
  </div>
}

function Cta({ compact = false }: { compact?: boolean }) {
  return compact
    ? <a className="pm-cta-link pm-cta-compact" href="/" aria-label="Armá el partido de tu grupo">Armá el tuyo <b aria-hidden="true">→</b></a>
    : <a className="pm-cta-link" href="/">Armá el partido de tu grupo <b aria-hidden="true">→</b></a>
}

function Unavailable({ title, text, retry }: { title: string; text: string; retry?: () => void }) {
  return <section className="pm-section pm-unavailable">
    <p className="pm-kicker">LINK DEL PARTIDO</p>
    <h1 className="pm-title">{title}</h1>
    <p className="pm-lead">{text}</p>
    <div className="pm-actions">{retry && <button type="button" className="pm-secondary" onClick={retry}>Reintentar</button>}<Cta /></div>
  </section>
}

export function PublicMatchView({ match }: { match: PublicMatch }) {
  const [one, two] = match.lineup.teams
  const reading = describePublicReading(match.lineup, match.reading)
  const venue = match.venue ?? ''
  const when = [formatKickoffTime(match.kickoffTime ?? ''), formatKickoffDate(match.kickoffDate ?? '')].filter(Boolean).join(' · ')
  return <>
    <section className="pm-section pm-hero">
      <p className="pm-kicker">PARTIDO CONFIRMADO · {one.players.length} VS {two.players.length}</p>
      <h1 className="pm-title">{venue || 'Así quedaron los equipos'}</h1>
      {when && <p className="pm-when"><span aria-hidden="true">⏱</span> {when}</p>}
      <div className="pm-versus">
        {[one, two].map((team, index) => <article className={index === 0 ? 'pm-team orange' : 'pm-team blue'} key={index} aria-label={team.name}>
          <h2>{team.name}</h2>
          <ul>{team.players.map((player, position) => <li key={`${player.name}-${position}`}>
            <i aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</i>
            <span>{playerLabel(player)}</span>
            {player.position && <small>{player.position}</small>}
          </li>)}</ul>
        </article>)}
      </div>
      {match.lineup.unassigned && <p className="pm-unassigned">Sin asignar: <strong>{playerLabel(match.lineup.unassigned)}</strong></p>}
    </section>

    <section className="pm-section" aria-labelledby="pm-board-title">
      <p className="pm-kicker">PIZARRA</p>
      <h2 className="pm-heading" id="pm-board-title">Así forman en la cancha</h2>
      <div className="pitches pm-pitches">
        <figure><figcaption className="pm-pitch-label orange">{one.name}</figcaption><PublicPitch team={one} /></figure>
        <figure><figcaption className="pm-pitch-label blue">{two.name}</figcaption><PublicPitch team={two} /></figure>
      </div>
    </section>

    <section className="pm-section pm-reading" aria-labelledby="pm-reading-title">
      <p className="pm-kicker">LECTURA DE LA CANCHA</p>
      <h2 className="pm-heading pm-verdict" id="pm-reading-title">{reading.headline}</h2>
      <p className="pm-lead">{reading.tagline}</p>
      <p className="pm-forecast">{reading.forecast}</p>
      {reading.duels.length > 0 && <>
        <h3 className="pm-subheading">Duelos clave</h3>
        <ul className="pm-duels">{reading.duels.map((duel, index) => <li key={index}>
          <p className="pm-duel-title">{duel.title}<small>{duel.line}</small></p>
          <div className="pm-duel-players">
            <span><i aria-hidden="true" style={{ backgroundColor: duel.one.color }}>{duel.one.icon}</i>{duel.one.name}</span>
            <b aria-label="contra">vs</b>
            <span><i aria-hidden="true" style={{ backgroundColor: duel.two.color }}>{duel.two.icon}</i>{duel.two.name}</span>
          </div>
        </li>)}</ul>
      </>}
      <h3 className="pm-subheading">Identidad de cada equipo</h3>
      <div className="pm-identities">{reading.teams.map((team, index) => <article className={index === 0 ? 'pm-identity orange' : 'pm-identity blue'} key={index}>
        <p className="pm-identity-team">{match.lineup.teams[index].name}</p>
        <h4>{team.trait}</h4>
        <p>{team.description}</p>
        {team.partnership && <p className="pm-partnership">{team.partnership}</p>}
      </article>)}</div>
    </section>

    <section className="pm-section pm-close" aria-labelledby="pm-close-title">
      <h2 className="pm-heading" id="pm-close-title">Armá el partido de tu grupo</h2>
      <p className="pm-lead">Cargás a los jugadores una vez, marcás quiénes vinieron y FulboParejo reparte la cancha para que salga parejo. Aprende de cada resultado. Gratis.</p>
      <Cta />
    </section>
  </>
}

export default function PublicMatchPage({ token }: { token: string }) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ready'; match: PublicMatch } | { status: 'missing' } | { status: 'error' }>(
    token ? { status: 'loading' } : { status: 'missing' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    // Also in partido.html; set here too in case the SPA shell served index.html.
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.append(robots) }
    robots.content = 'noindex, nofollow'
  }, [])

  useEffect(() => {
    if (!token) return
    let live = true
    setState({ status: 'loading' })
    publicMatchApi.load(token)
      .then((match) => { if (live) setState(match ? { status: 'ready', match } : { status: 'missing' }) })
      .catch(() => { if (live) setState({ status: 'error' }) })
    return () => { live = false }
  }, [token, attempt])

  useEffect(() => {
    const header = state.status === 'ready'
      ? formatMatchHeader({ venue: state.match.venue ?? '', date: state.match.kickoffDate ?? '', time: state.match.kickoffTime ?? '' })
      : ''
    document.title = header ? `${header} · Fulbo Parejo` : 'Partido armado · Fulbo Parejo'
  }, [state])

  return <main className="pm-shell">
    <header className="pm-masthead">
      <a className="pm-brand" href="/" aria-label="FulboParejo, ir al inicio">Fulbo<em>Parejo</em></a>
      <Cta compact />
    </header>
    {state.status === 'loading' && <div className="tab-loader pm-loader" role="status"><span aria-hidden="true">⚽</span><p>Cargando el partido…</p></div>}
    {state.status === 'ready' && <PublicMatchView match={state.match} />}
    {state.status === 'missing' && <Unavailable title="Este partido ya no está disponible" text="El link venció o quien organizó el partido lo desactivó. Pedile uno nuevo, o armá el partido de tu grupo." />}
    {state.status === 'error' && <Unavailable title="No pudimos cargar el partido" text="Revisá tu conexión y volvé a intentar." retry={() => setAttempt((value) => value + 1)} />}
    <footer className="pm-footer"><p>Esta página muestra sólo los nombres del partido. Las valoraciones del grupo son privadas.</p></footer>
  </main>
}
