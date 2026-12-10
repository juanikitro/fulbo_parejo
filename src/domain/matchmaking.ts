import { isGoalkeeper, operationalRating, positionLine, positions, type MatchProposal, type Player, type Position, type PositionLine, type Team } from './types'
import { pairChemistry, type PairChemistry } from './chemistry'
import { noTeamAssignments, validateTeamAssignments, type TeamAssignments } from './teamAssignments'

const GOALKEEPER_COMPENSATION = 0.4
const LINE_POSITION_PENALTY = 0.16
const EXACT_POSITION_PENALTY = 0.08
const SECONDARY_POSITION_WEIGHT = 0.5
const CHEMISTRY_WEIGHT = 0.08
const DEFAULT_GUEST_WEIGHT = 6

const total = (players: Player[]) => players.reduce((sum, player) => sum + operationalRating(player), 0)
type Candidate = Pick<Player, 'preferredPosition' | 'secondaryPosition'> & {
  rating: number
  rosterId?: string
}
const rosterCandidate = (player: Player) => ({
  value: player,
  rosterId: player.id,
  rating: operationalRating(player),
  preferredPosition: player.preferredPosition,
  secondaryPosition: player.secondaryPosition,
})
const candidateTotal = (players: Candidate[]) => players.reduce((sum, player) => sum + player.rating, 0)
const isPrimaryKeeper = (player: Candidate) => isGoalkeeper(player.preferredPosition)
const coversGoalkeeper = (player: Candidate) => isPrimaryKeeper(player) || isGoalkeeper(player.secondaryPosition)
type KeeperTargets = { covered: number; primary: number }
const coverage = <T>(primary: T | undefined, secondary: T | undefined, target: T) =>
  primary === target ? 1 : secondary === target ? SECONDARY_POSITION_WEIGHT : 0
const lineCoverage = ({ preferredPosition, secondaryPosition }: Candidate, line: PositionLine) =>
  coverage(preferredPosition && positionLine[preferredPosition], secondaryPosition && positionLine[secondaryPosition], line)
const exactCoverage = ({ preferredPosition, secondaryPosition }: Candidate, position: Position) =>
  coverage(preferredPosition, secondaryPosition, position)

const positionPenalty = (one: Candidate[], two: Candidate[]) => {
  const linePenalty = ['defence', 'midfield', 'attack'] as const
  const byLine = linePenalty.reduce((penalty, line) => {
    const oneCount = one.reduce((count, player) => count + lineCoverage(player, line), 0)
    const twoCount = two.reduce((count, player) => count + lineCoverage(player, line), 0)
    return penalty + Math.abs(oneCount - twoCount) * LINE_POSITION_PENALTY
  }, 0)
  const byPosition = positions.filter((position) => !isGoalkeeper(position)).reduce((penalty, position) => {
    const oneCount = one.reduce((count, player) => count + exactCoverage(player, position), 0)
    const twoCount = two.reduce((count, player) => count + exactCoverage(player, position), 0)
    return penalty + Math.abs(oneCount - twoCount) * EXACT_POSITION_PENALTY
  }, 0)
  return byLine + byPosition
}

const adjustedStrength = (players: Candidate[]) =>
  candidateTotal(players) - (players.some(coversGoalkeeper) ? 0 : GOALKEEPER_COMPENSATION)

const teamChemistry = (players: Candidate[], chemistry: PairChemistry) => players.reduce((score, player, index) => {
  const rosterId = player.rosterId
  return rosterId === undefined ? score : score + players.slice(index + 1).reduce((pairs, teammate) =>
    teammate.rosterId === undefined ? pairs : pairs + pairChemistry(chemistry, rosterId, teammate.rosterId), 0)
}, 0)

const score = (one: Candidate[], two: Candidate[], targets: KeeperTargets, chemistry: PairChemistry, usePositions: boolean) => {
  const oneCovered = one.some(coversGoalkeeper)
  const twoCovered = two.some(coversGoalkeeper)
  const missingCoverage = targets.covered - Number(oneCovered) - Number(twoCovered)
  const missingPrimary = targets.primary - Number(one.some(isPrimaryKeeper)) - Number(two.some(isPrimaryKeeper))
  const goalkeeperPenalty = (missingCoverage + missingPrimary) * 100
  const strengthGap = Math.abs(candidateTotal(one) - (oneCovered ? 0 : GOALKEEPER_COMPENSATION) -
    (candidateTotal(two) - (twoCovered ? 0 : GOALKEEPER_COMPENSATION)))
  return strengthGap + (usePositions ? positionPenalty(one, two) : 0) + goalkeeperPenalty - (teamChemistry(one, chemistry) + teamChemistry(two, chemistry)) * CHEMISTRY_WEIGHT
}

const splitEven = <T extends Candidate>(players: T[], chemistry: PairChemistry, usePositions: boolean, assignments: TeamAssignments) => {
  const targetSize = players.length / 2
  const remaining = [...players].sort((a, b) => b.rating - a.rating)
  const one: T[] = []
  const two: T[] = []
  const goalkeepers = remaining.filter(coversGoalkeeper).sort((a, b) => Number(isPrimaryKeeper(b)) - Number(isPrimaryKeeper(a)))
  const targets = { covered: Math.min(2, goalkeepers.length), primary: Math.min(2, goalkeepers.filter(isPrimaryKeeper).length) }

  if (assignments.size) {
    for (const player of players) {
      const team = player.rosterId === undefined ? undefined : assignments.get(player.rosterId)
      if (team) (team === 'teamOne' ? one : two).push(player)
    }
    // Seed a free keeper only where one fits and keep all extra keepers eligible.
    for (const team of [one, two]) {
      if (team.length >= targetSize || team.some((player) => coversGoalkeeper(player))) continue
      const keeper = goalkeepers.find((player) => !one.includes(player) && !two.includes(player))
      if (keeper) team.push(keeper)
    }
    for (const player of [...one, ...two]) remaining.splice(remaining.indexOf(player), 1)
  } else if (goalkeepers.length >= 2) {
    one.push(goalkeepers[0])
    two.push(goalkeepers[1])
    remaining.splice(remaining.indexOf(goalkeepers[0]), 1)
    remaining.splice(remaining.indexOf(goalkeepers[1]), 1)
  } else if (goalkeepers.length === 1) {
    one.push(goalkeepers[0])
    remaining.splice(remaining.indexOf(goalkeepers[0]), 1)
  }

  for (const player of remaining) {
    if (one.length === targetSize) two.push(player)
    else if (two.length === targetSize) one.push(player)
    else if (adjustedStrength(one) <= adjustedStrength(two)) one.push(player)
    else two.push(player)
  }

  let improved = true
  let resultScore = score(one, two, targets, chemistry, usePositions)
  while (improved) {
    improved = false
    let best = resultScore
    let swap: [number, number] | undefined
    for (let first = 0; first < one.length; first += 1) {
      if (one[first].rosterId !== undefined && assignments.has(one[first].rosterId!)) continue
      for (let second = 0; second < two.length; second += 1) {
        if (two[second].rosterId !== undefined && assignments.has(two[second].rosterId!)) continue
        const firstTeam = [...one]
        const secondTeam = [...two]
        ;[firstTeam[first], secondTeam[second]] = [secondTeam[second], firstTeam[first]]
        const candidate = score(firstTeam, secondTeam, targets, chemistry, usePositions)
        if (candidate < best - 0.000001) {
          best = candidate
          swap = [first, second]
        }
      }
    }
    if (swap) {
      ;[one[swap[0]], two[swap[1]]] = [two[swap[1]], one[swap[0]]]
      resultScore = best
      improved = true
    }
  }
  return { one, two, score: resultScore }
}

const asTeam = (name: string, players: Player[]): Team => ({ name, players, operationalRating: total(players) })

export function findComparableSwap(player: Player, opponents: Player[], assignments: TeamAssignments = noTeamAssignments) {
  if (assignments.has(player.id)) return undefined
  const available = assignments.size ? opponents.filter((candidate) => !assignments.has(candidate.id)) : opponents
  const samePosition = available.filter((candidate) => candidate.preferredPosition === player.preferredPosition)
  const distance = (candidate: Player) => Math.abs(operationalRating(candidate) - operationalRating(player))
  const sameGoalkeeperStatus = available.filter((candidate) => isGoalkeeper(candidate.preferredPosition) === isGoalkeeper(player.preferredPosition))
  const exactSecondary = sameGoalkeeperStatus.filter((candidate) => distance(candidate) <= 1.5 && (
    (player.preferredPosition && candidate.secondaryPosition === player.preferredPosition) ||
    (player.secondaryPosition && [candidate.preferredPosition, candidate.secondaryPosition].includes(player.secondaryPosition))))
  const sameLine = player.preferredPosition && !isGoalkeeper(player.preferredPosition)
    ? available.filter((candidate) => candidate.preferredPosition && positionLine[candidate.preferredPosition] === positionLine[player.preferredPosition!])
    : []
  const compatible = [samePosition, exactSecondary, sameLine, sameGoalkeeperStatus].find((matches) => matches.length) ?? []
  const candidate = [...compatible].sort((one, two) => distance(one) - distance(two))[0]
  return candidate && distance(candidate) <= 1.5 ? candidate : undefined
}

function chooseTeams<T extends Candidate>(active: T[], chemistry: PairChemistry, usePositions = true, assignments: TeamAssignments = noTeamAssignments) {
  if (active.length < 2) throw new Error('Se necesitan al menos dos convocados para armar equipos.')

  const candidates = active.length % 2 === 0 ? [{ selected: active, unassigned: undefined }] : active.filter((player) => !player.rosterId || !assignments.has(player.rosterId)).map((unassigned) => ({ selected: active.filter((player) => player !== unassigned), unassigned }))
  let best: { one: T[]; two: T[]; unassigned?: T; score: number } | undefined

  for (const candidate of candidates) {
    const split = splitEven(candidate.selected, chemistry, usePositions, assignments)
    if (!best || split.score < best.score) best = { ...split, unassigned: candidate.unassigned }
  }

  if (!best) throw new Error('No se pudo generar un armado.')
  return best
}

const arrangementKey = (one: readonly Player[], two: readonly Player[], unassigned?: Player) => JSON.stringify([
  [one, two].map((players) => JSON.stringify(players.map(({ id }) => id).sort())).sort(),
  unassigned?.id ?? null,
])

export const matchArrangementKey = ({ teamOne, teamTwo, unassigned }: MatchProposal) =>
  arrangementKey(teamOne.players, teamTwo.players, unassigned)

export function createMatchProposal(players: Player[], chemistry: PairChemistry = new Map(), sufficientChemistry?: PairChemistry, assignments: TeamAssignments = noTeamAssignments): MatchProposal {
  const active = players.filter((player) => !player.archived).map(rosterCandidate)
  if (assignments.size) validateTeamAssignments(active.map(({ value }) => value), assignments)
  const best = chooseTeams(active, chemistry, true, assignments)
  const choiceKey = ({ one, two, unassigned }: typeof best) =>
    arrangementKey(one.map(({ value }) => value), two.map(({ value }) => value), unassigned?.value)
  const optimizationEvidence = sufficientChemistry === undefined ? undefined : (() => {
    const key = choiceKey(best)
    return {
      arrangementKey: key,
      positionChangedArrangement: active.some(({ preferredPosition, secondaryPosition }) =>
        [preferredPosition, secondaryPosition].some((p) => p && !isGoalkeeper(p))) &&
        choiceKey(chooseTeams(active, chemistry, false, assignments)) !== key,
      chemistryChangedArrangement: sufficientChemistry.size > 0 &&
        choiceKey(chooseTeams(active, new Map(), true, assignments)) !== key &&
        choiceKey(chooseTeams(active, sufficientChemistry, true, assignments)) === key,
    }
  })()
  const teamOne = asTeam('Equipo Claro', best.one.map(({ value }) => value))
  const teamTwo = asTeam('Equipo Oscuro', best.two.map(({ value }) => value))
  return {
    teamOne,
    teamTwo,
    unassigned: best.unassigned?.value,
    balanceGap: Math.abs(teamOne.operationalRating - teamTwo.operationalRating),
    goalkeeperCompensation: GOALKEEPER_COMPENSATION,
    positionPenalty: positionPenalty(best.one, best.two),
    ...(optimizationEvidence ? { optimizationEvidence } : {}),
  }
}

export type MatchParticipant =
  | { kind: 'roster'; player: Player }
  | { kind: 'guest'; id: string; neutralWeight?: number }

export type ParticipantIdentity = { id: string } & ({ kind: 'roster' } | { kind: 'guest' })

export function createParticipantProposal(participants: readonly MatchParticipant[], chemistry: PairChemistry = new Map(), assignments: TeamAssignments = noTeamAssignments) {
  const active = participants.flatMap((participant): (Candidate & { identity: ParticipantIdentity })[] => {
    if (participant.kind === 'roster') {
      const { player } = participant
      if (player.archived) return []
      return [{ ...rosterCandidate(player), identity: { kind: 'roster', id: player.id } }]
    }
    const weight = participant.neutralWeight ?? DEFAULT_GUEST_WEIGHT
    return [{ rating: Number.isFinite(weight) ? weight : DEFAULT_GUEST_WEIGHT, identity: { kind: 'guest', id: participant.id } }]
  })
  if (assignments.size) validateTeamAssignments(active.filter(({ rosterId }) => rosterId !== undefined).map(({ identity }) => identity), assignments, active.length)
  const best = chooseTeams(active, chemistry, true, assignments)
  return {
    teamOne: best.one.map(({ identity }) => identity),
    teamTwo: best.two.map(({ identity }) => identity),
    unassigned: best.unassigned?.identity,
  }
}
