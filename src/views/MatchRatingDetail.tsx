import { useEffect, useRef } from 'react'
import { performanceLevels } from '../domain/elo'
import { EVEN_MARGIN, explainMatchRatings, type MatchRatingExplanation } from '../domain/ratingExplanation'
import type { HistoryEntry } from '../lib/repository'
import { useSheet } from '../lib/sheetGestures'

const teamName = (team: 1 | 2) => team === 1 ? 'Claro' : 'Oscuro'
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`
const offsetClass = (value: number) => value > 0 ? 'positive-offset' : value < 0 ? 'negative-offset' : ''
// The surprise uses the same "about even" threshold as the prediction.
const EVEN = EVEN_MARGIN

export const resultLabel = (entry: Pick<HistoryEntry, 'outcome' | 'goalDifference'>) =>
  entry.outcome === 'draw' ? 'Empate' : `Ganó ${teamName(entry.outcome === 'team_one' ? 1 : 2)}`

/** Plain-language reading of the expected margin, the result and what the gap does to the ratings. */
export function describeMatchOutlook(explanation: MatchRatingExplanation, entry: Pick<HistoryEntry, 'outcome' | 'goalDifference'>) {
  const { expectedMargin, actualMargin, surprise } = explanation
  const expected = Math.abs(expectedMargin) < EVEN ? 'Los equipos llegaban parejos.'
    : `${teamName(expectedMargin > 0 ? 1 : 2)} llegaba como favorito por ${Math.abs(expectedMargin).toFixed(2)} goles.`
  const counted = Math.abs(actualMargin)
  const actual = entry.outcome === 'draw' ? 'Empate.'
    : !entry.goalDifference ? `${resultLabel(entry)} (sin diferencia cargada: cuenta como ${counted}).`
    : entry.goalDifference !== counted ? `${resultLabel(entry)} por ${entry.goalDifference} (cuenta como ${counted}).`
    : `${resultLabel(entry)} por ${entry.goalDifference}.`
  if (Math.abs(surprise) < EVEN) return { expected, actual, verdict: 'Salió casi como se esperaba: el resultado mueve poco las medias.' }
  const better: 1 | 2 = surprise > 0 ? 1 : 2
  const worse: 1 | 2 = better === 1 ? 2 : 1
  const winner = entry.outcome === 'team_one' ? 1 : entry.outcome === 'team_two' ? 2 : null
  // Name each team by its own perspective: the one that beat the prediction gains.
  const subject: 1 | 2 = winner ?? better
  const gain = subject === better
  const verdict = `${teamName(subject)} rindió ${Math.abs(surprise).toFixed(2)} goles ${gain ? 'más' : 'menos'} de lo esperado: por el resultado, sus jugadores ${gain ? 'suben' : 'bajan'} y los de ${teamName(subject === 1 ? 2 : 1)} ${gain ? 'bajan' : 'suben'}${winner === worse ? `, aunque ${teamName(winner)} haya ganado` : ''}.`
  return { expected, actual, verdict }
}

const voteLabel = (rating: number) => performanceLevels.find(({ value }) => value === rating)?.label ?? 'Normal'

type Props = { entry: HistoryEntry; onClose: () => void }

/** Why every rating moved in one match: the result against the prediction, then each vote within its team. */
export function MatchRatingDetail({ entry, onClose }: Props) {
  const sheet = useSheet<HTMLElement>(onClose)
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => { closeButton.current?.focus() }, [])
  const explanation = explainMatchRatings(entry)
  const outlook = explanation && describeMatchOutlook(explanation, entry)
  const date = new Date(entry.createdAt).toLocaleDateString('es-AR')
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section ref={sheet} className="result-modal match-rating-detail" role="dialog" aria-modal="true" aria-labelledby="match-rating-title"
      onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading"><div><p className="eyebrow">POR QUÉ CAMBIÓ CADA MEDIA</p><h2 id="match-rating-title">{date} · {resultLabel(entry)}{entry.goalDifference !== null ? ` · Δ ${entry.goalDifference}` : ''}</h2></div>
        <button type="button" ref={closeButton} aria-label="Cerrar" onClick={onClose}>×</button></div>
      {explanation && outlook ? <>
        <div className="match-outlook"><p>{outlook.expected}</p><p>{outlook.actual}</p><p><strong>{outlook.verdict}</strong></p></div>
        {explanation.teams.map(({ team, expectedStrength, players }) => <section key={team} className="match-rating-team" aria-label={teamName(team)}>
          <h3>{teamName(team)} · media {expectedStrength.toFixed(2)}</h3>
          <ul>{players.map((player) => <li key={player.playerId}>
            <div className="match-rating-row"><strong>{player.playerName}</strong><span className={offsetClass(player.total)}>{signed(player.total)}</span></div>
            <small>Resultado vs. lo esperado {signed(player.fromResult)} · Voto {voteLabel(player.performanceRating)} {signed(player.fromPerformance)}</small>
          </li>)}</ul>
        </section>)}
        <p className="muted match-rating-note">El voto se compara con el promedio de su equipo, así que dentro de cada equipo suma cero. La parte del resultado varía entre jugadores según cuán seguro está el modelo de su nivel (±) y con quién jugaron antes.</p>
      </> : <>
        <p className="muted">No hay datos guardados para desglosar este partido.</p>
        <ul className="match-rating-totals">{entry.playerOffsets.map(({ playerId, playerName, offset }) => <li key={playerId}><strong>{playerName}</strong><span className={offsetClass(offset)}>{signed(offset)}</span></li>)}</ul>
      </>}
    </section>
  </div>
}
