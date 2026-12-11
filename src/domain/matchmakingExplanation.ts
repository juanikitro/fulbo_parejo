import { CHEMISTRY_CONFIDENCE_MATCHES } from './chemistry'
import { matchArrangementKey } from './matchmaking'
import { assignLineups, medianRating, primaryKeeperRating, STAND_IN_KEEPER_DISCOUNT, standInIndex, standInKeeperRating } from './lineup'
import { isGoalkeeper, operationalRating, positionLine, type MatchProposal, type Player, type Team } from './types'

const outfieldLines = [
  ['defence', 'defensa'],
  ['midfield', 'medio'],
  ['attack', 'ataque'],
] as const

const goalkeeperCoverage = ({ players }: Team) => players.some(({ preferredPosition }) => isGoalkeeper(preferredPosition))
  ? 'arquero principal' : players.some(({ secondaryPosition }) => isGoalkeeper(secondaryPosition))
    ? 'arquero como posición secundaria' : 'sin cobertura de arquero'

// Describes the lineup the matcher would field for these exact teams, including after manual changes.
function lineupCriteria(one: Player[], two: Player[]) {
  const teams = [one, two].map((team) => team.map((player) => ({ ...player, rating: operationalRating(player) })))
  const { lineups } = assignLineups(teams[0], teams[1])
  const criteria: string[] = []
  teams.forEach((team, side) => {
    const standIn = team[standInIndex(lineups[side])]
    if (!standIn) return
    const rivalKeeper = primaryKeeperRating(teams[1 - side], lineups[1 - side])
    const rating = standInKeeperRating(rivalKeeper, medianRating(teams.flat().map(({ rating }) => rating)))
    const reference = rivalKeeper === undefined ? 'mitad de tabla de la convocatoria' : `${Math.round(STAND_IN_KEEPER_DISCOUNT * 100)}% por debajo del arquero rival`
    criteria.push(`${standIn.name} ataja con su posición secundaria; para el balance cuenta como ${rating.toFixed(2)}, ${reference}.`)
  })
  const lines = outfieldLines.flatMap(([line, label]) => {
    const count = (side: 0 | 1) => lineups[side].filter((role) => role && positionLine[role.position] === line).length
    return count(0) + count(1) ? [`${label} ${count(0)}–${count(1)}`] : []
  })
  if (lines.length) criteria.push(`Líneas en cancha: ${lines.join(' · ')}.`)
  const moved = teams.flatMap((team, side) => team.flatMap((player, index) => {
    const role = lineups[side][index]
    return role?.source === 'secondary' && !isGoalkeeper(role.position) ? [`${player.name} como ${role.position}`] : []
  }))
  if (moved.length) criteria.push(`Posiciones secundarias usadas: ${moved.join(', ')}.`)
  return criteria
}

export function describeMatchProposal(proposal: MatchProposal, { manuallyAdjusted = false } = {}) {
  const { teamOne, teamTwo, unassigned, optimizationEvidence } = proposal
  const adjusted = manuallyAdjusted || Boolean(optimizationEvidence && matchArrangementKey(proposal) !== optimizationEvidence.arrangementKey)
  const evidence = adjusted ? undefined : optimizationEvidence
  const gap = proposal.balanceGap.toFixed(2)
  const summary = [`Δ ${gap} en la suma de medias operativas`]
  const criteria = [`Arqueros: ${teamOne.name}, ${goalkeeperCoverage(teamOne)}; ${teamTwo.name}, ${goalkeeperCoverage(teamTwo)}.`]
  if (adjusted) {
    summary.push('ajuste manual')
    criteria.unshift('Los equipos se ajustaron manualmente; los criterios del armado automático no explican los cambios.')
  }
  criteria.push(...lineupCriteria(teamOne.players, teamTwo.players))
  if (evidence?.positionChangedArrangement) criteria.push('El ajuste por posiciones cambió esta propuesta. La posición secundaria sólo se usa cuando empareja las líneas.')
  if (evidence?.chemistryChangedArrangement) {
    summary.push('química decisiva')
    criteria.push(`La historia de parejas con al menos ${CHEMISTRY_CONFIDENCE_MATCHES} partidos en el mismo equipo cambió esta propuesta.`)
  }
  if (unassigned) {
    summary.push(`${unassigned.name} sin asignar`)
    criteria.push(`${unassigned.name} quedó sin asignar en una convocatoria impar.`)
  }
  return { summary: summary.join(' · '), criteria }
}
