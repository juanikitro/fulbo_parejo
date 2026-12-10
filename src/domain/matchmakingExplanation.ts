import { CHEMISTRY_CONFIDENCE_MATCHES } from './chemistry'
import { matchArrangementKey } from './matchmaking'
import { isGoalkeeper, positionLine, type MatchProposal, type Team } from './types'

const outfieldLines = [
  ['defence', 'defensa'],
  ['midfield', 'medio'],
  ['attack', 'ataque'],
] as const

const goalkeeperCoverage = ({ players }: Team) => players.some(({ preferredPosition }) => isGoalkeeper(preferredPosition))
  ? 'arquero principal' : players.some(({ secondaryPosition }) => isGoalkeeper(secondaryPosition))
    ? 'arquero como posición secundaria' : 'sin cobertura de arquero'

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
  const lines = outfieldLines.flatMap(([line, label]) => {
    const count = (team: Team) => team.players.filter(({ preferredPosition }) => preferredPosition && positionLine[preferredPosition] === line).length
    const one = count(teamOne)
    const two = count(teamTwo)
    return one + two ? [`${label} ${one}–${two}`] : []
  })
  if (lines.length) criteria.push(`Líneas principales: ${lines.join(' · ')}.`)
  if (evidence?.positionChangedArrangement) criteria.push('El ajuste por posiciones cambió esta propuesta. La cobertura secundaria tiene menor peso.')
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
