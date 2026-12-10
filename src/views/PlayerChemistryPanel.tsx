import { CHEMISTRY_CONFIDENCE_MATCHES, chemistryExtremes, type ChemistryPair } from '../domain/chemistry'
import type { Player } from '../domain/types'

type TeamMember = Pick<Player, 'id' | 'name' | 'icon' | 'color'>
type TeammatePair = ChemistryPair & { teammate: TeamMember }

function ChemistryRanking({ title, pairs }: { title: string; pairs: TeammatePair[] }) {
  return <div>
    <h3>{title}</h3>
    {pairs.length ? <ol>{pairs.map(({ teammate, score, matches }) => <li key={teammate.id}>
      <span className="chemistry-avatar" style={{ backgroundColor: teammate.color }} aria-hidden="true">{teammate.icon}</span>
      <div><strong>{teammate.name}</strong><small>{matches === 1 ? '1 partido en equipo' : `${matches} partidos juntos`}{matches < CHEMISTRY_CONFIDENCE_MATCHES ? ' · Poca evidencia' : ''}</small></div>
      <strong className={score > 0 ? 'positive-offset' : score < 0 ? 'negative-offset' : undefined}>{score > 0 ? '+' : ''}{score.toFixed(2)}</strong>
    </li>)}</ol> : <p className="muted">No hay más compañeros para comparar.</p>}
  </div>
}

export default function PlayerChemistryPanel({ playerId, players, pairs }: {
  playerId: string
  players: readonly TeamMember[]
  pairs: readonly ChemistryPair[]
}) {
  const byId = new Map(players.map((player) => [player.id, player]))
  const teammates = pairs.flatMap((pair) => {
    const [first, second] = pair.playerIds
    const otherId = first === playerId ? second : second === playerId ? first : undefined
    const teammate = otherId !== undefined && otherId !== playerId ? byId.get(otherId) : undefined
    return teammate ? [{ ...pair, teammate }] : []
  })
  if (!teammates.length) return <p className="muted">Todavía no compartió equipo con otro jugador.</p>

  const { strongest, weakest } = chemistryExtremes(teammates)
  return <section className="player-chemistry-panel" aria-label="Química con compañeros">
    <ChemistryRanking title="Mejor química" pairs={strongest} />
    <ChemistryRanking title="Menor química" pairs={weakest} />
  </section>
}
