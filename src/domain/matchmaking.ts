import { isGoalkeeper, operationalRating, positionLine, type MatchProposal, type Player, type Team } from './types'
import { assignLineups, medianRating, primaryKeeperRating, standInIndex, standInKeeperRating } from './lineup'
import { pairChemistry, type PairChemistry } from './chemistry'
import { noTeamAssignments, validateTeamAssignments, type TeamAssignments } from './teamAssignments'
import { RATING_SCALE } from './elo'

// A team with nobody able to keep loses this fraction of the call-up median rating.
const GOALKEEPER_COMPENSATION = 0.08
const keeperCompensation = (median: number) => median * GOALKEEPER_COMPENSATION
const CHEMISTRY_WEIGHT = 0.08
// Outweighs any rating gap but stays below the keeper-distribution penalty (100 per missing keeper).
const GOALKEEPER_ORDER_PENALTY = 50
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
// 2: a primary keeper plays in goal; 1: only a secondary-position keeper; 0: no keeper.
const keeperTier = (team: Candidate[]) => team.some(isPrimaryKeeper) ? 2 : team.some(coversGoalkeeper) ? 1 : 0
const average = (team: Candidate[]) => team.length ? candidateTotal(team) / team.length : 0

// The team with the weaker goalkeeping must end with a strictly higher average; equal tiers just balance.
const goalkeeperOrderPenalty = (one: Candidate[], two: Candidate[]) => {
  const [tierOne, tierTwo] = [keeperTier(one), keeperTier(two)]
  if (tierOne === tierTwo) return 0
  const [weaker, stronger] = tierOne < tierTwo ? [one, two] : [two, one]
  const margin = average(weaker) - average(stronger)
  return margin > 0 ? 0 : GOALKEEPER_ORDER_PENALTY - margin
}
type LineupSummary = {
  penalty: number
  standIns: readonly [Candidate | undefined, Candidate | undefined]
  keeperRatings: readonly [number | undefined, number | undefined]
}
type LineupLookup = (one: Candidate[], two: Candidate[]) => LineupSummary
type ScoreContext = { covered: number; primary: number; median: number; lineups: LineupLookup }

// Lineups depend only on who is in each team, so the split search reuses them across swaps and runs.
const lineupCache = (): LineupLookup => {
  const ids = new Map<Candidate, number>()
  const entries = new Map<string, LineupSummary>()
  const key = (team: Candidate[]) => team.map((player) => {
    if (!ids.has(player)) ids.set(player, ids.size)
    return ids.get(player)!
  }).sort((a, b) => a - b).join(',')
  return (one, two) => {
    const entryKey = `${key(one)}|${key(two)}`
    const cached = entries.get(entryKey)
    if (cached) return cached
    const { lineups, penalty } = assignLineups(one, two)
    const standIn = (team: Candidate[], side: 0 | 1) => team[standInIndex(lineups[side])]
    const summary: LineupSummary = {
      penalty,
      standIns: [standIn(one, 0), standIn(two, 1)],
      keeperRatings: [primaryKeeperRating(one, lineups[0]), primaryKeeperRating(two, lineups[1])],
    }
    entries.set(entryKey, summary)
    return summary
  }
}

const adjustedStrength = (players: Candidate[], median: number) =>
  candidateTotal(players) - (players.some(coversGoalkeeper) ? 0 : keeperCompensation(median))

const teamChemistry = (players: Candidate[], chemistry: PairChemistry) => players.reduce((score, player, index) => {
  const rosterId = player.rosterId
  return rosterId === undefined ? score : score + players.slice(index + 1).reduce((pairs, teammate) =>
    teammate.rosterId === undefined ? pairs : pairs + pairChemistry(chemistry, rosterId, teammate.rosterId), 0)
}, 0)

const score = (one: Candidate[], two: Candidate[], context: ScoreContext, chemistry: PairChemistry, usePositions: boolean) => {
  const oneCovered = one.some(coversGoalkeeper)
  const twoCovered = two.some(coversGoalkeeper)
  const missingCoverage = context.covered - Number(oneCovered) - Number(twoCovered)
  const missingPrimary = context.primary - Number(one.some(isPrimaryKeeper)) - Number(two.some(isPrimaryKeeper))
  const goalkeeperPenalty = (missingCoverage + missingPrimary) * 100
  const { penalty, standIns, keeperRatings } = context.lineups(one, two)
  // A stand-in keeper counts as a keeper (see standInKeeperRating), not with his field rating.
  const strength = (team: Candidate[], side: 0 | 1, covered: boolean) => {
    const standIn = standIns[side]
    const keeperAdjustment = standIn ? standInKeeperRating(keeperRatings[1 - side], context.median) - standIn.rating : 0
    return candidateTotal(team) + keeperAdjustment - (covered ? 0 : keeperCompensation(context.median))
  }
  const strengthGap = Math.abs(strength(one, 0, oneCovered) - strength(two, 1, twoCovered))
  return strengthGap + (usePositions ? penalty : 0) + goalkeeperPenalty + goalkeeperOrderPenalty(one, two) - (teamChemistry(one, chemistry) + teamChemistry(two, chemistry)) * CHEMISTRY_WEIGHT
}

const splitEven = <T extends Candidate>(players: T[], chemistry: PairChemistry, usePositions: boolean, assignments: TeamAssignments, lineups: LineupLookup) => {
  const targetSize = players.length / 2
  const remaining = [...players].sort((a, b) => b.rating - a.rating)
  const one: T[] = []
  const two: T[] = []
  const goalkeepers = remaining.filter(coversGoalkeeper).sort((a, b) => Number(isPrimaryKeeper(b)) - Number(isPrimaryKeeper(a)))
  const targets = { covered: Math.min(2, goalkeepers.length), primary: Math.min(2, goalkeepers.filter(isPrimaryKeeper).length), median: medianRating(players.map(({ rating }) => rating)), lineups }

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
    else if (adjustedStrength(one, targets.median) <= adjustedStrength(two, targets.median)) one.push(player)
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

// A comparable swap may differ by at most 15% of the rating scale (15 points).
const SWAP_TOLERANCE_SHARE = 0.15

export function findComparableSwap(player: Player, opponents: Player[], assignments: TeamAssignments = noTeamAssignments) {
  if (assignments.has(player.id)) return undefined
  const tolerance = RATING_SCALE * SWAP_TOLERANCE_SHARE
  const available = assignments.size ? opponents.filter((candidate) => !assignments.has(candidate.id)) : opponents
  const samePosition = available.filter((candidate) => candidate.preferredPosition === player.preferredPosition)
  const distance = (candidate: Player) => Math.abs(operationalRating(candidate) - operationalRating(player))
  const sameGoalkeeperStatus = available.filter((candidate) => isGoalkeeper(candidate.preferredPosition) === isGoalkeeper(player.preferredPosition))
  const exactSecondary = sameGoalkeeperStatus.filter((candidate) => distance(candidate) <= tolerance && (
    (player.preferredPosition && candidate.secondaryPosition === player.preferredPosition) ||
    (player.secondaryPosition && [candidate.preferredPosition, candidate.secondaryPosition].includes(player.secondaryPosition))))
  const sameLine = player.preferredPosition && !isGoalkeeper(player.preferredPosition)
    ? available.filter((candidate) => candidate.preferredPosition && positionLine[candidate.preferredPosition] === positionLine[player.preferredPosition!])
    : []
  const compatible = [samePosition, exactSecondary, sameLine, sameGoalkeeperStatus].find((matches) => matches.length) ?? []
  const candidate = [...compatible].sort((one, two) => distance(one) - distance(two))[0]
  return candidate && distance(candidate) <= tolerance ? candidate : undefined
}

function chooseTeams<T extends Candidate>(active: T[], chemistry: PairChemistry, usePositions: boolean, assignments: TeamAssignments, lineups: LineupLookup) {
  if (active.length < 2) throw new Error('Se necesitan al menos dos convocados para armar equipos.')

  const candidates = active.length % 2 === 0 ? [{ selected: active, unassigned: undefined }] : active.filter((player) => !player.rosterId || !assignments.has(player.rosterId)).map((unassigned) => ({ selected: active.filter((player) => player !== unassigned), unassigned }))
  let best: { one: T[]; two: T[]; unassigned?: T; score: number } | undefined

  for (const candidate of candidates) {
    const split = splitEven(candidate.selected, chemistry, usePositions, assignments, lineups)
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
  const lineups = lineupCache()
  const best = chooseTeams(active, chemistry, true, assignments, lineups)
  const choiceKey = ({ one, two, unassigned }: typeof best) =>
    arrangementKey(one.map(({ value }) => value), two.map(({ value }) => value), unassigned?.value)
  const optimizationEvidence = sufficientChemistry === undefined ? undefined : (() => {
    const key = choiceKey(best)
    return {
      arrangementKey: key,
      positionChangedArrangement: active.some(({ preferredPosition, secondaryPosition }) =>
        [preferredPosition, secondaryPosition].some((p) => p && !isGoalkeeper(p))) &&
        choiceKey(chooseTeams(active, chemistry, false, assignments, lineups)) !== key,
      chemistryChangedArrangement: sufficientChemistry.size > 0 &&
        choiceKey(chooseTeams(active, new Map(), true, assignments, lineups)) !== key &&
        choiceKey(chooseTeams(active, sufficientChemistry, true, assignments, lineups)) === key,
    }
  })()
  const teamOne = asTeam('Equipo Claro', best.one.map(({ value }) => value))
  const teamTwo = asTeam('Equipo Oscuro', best.two.map(({ value }) => value))
  return {
    teamOne,
    teamTwo,
    unassigned: best.unassigned?.value,
    balanceGap: Math.abs(teamOne.operationalRating - teamTwo.operationalRating),
    goalkeeperCompensation: keeperCompensation(medianRating(active.map(({ rating }) => rating))),
    positionPenalty: lineups(best.one, best.two).penalty,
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
  const best = chooseTeams(active, chemistry, true, assignments, lineupCache())
  return {
    teamOne: best.one.map(({ identity }) => identity),
    teamTwo: best.two.map(({ identity }) => identity),
    unassigned: best.unassigned?.identity,
  }
}
