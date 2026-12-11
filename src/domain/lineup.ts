import { isGoalkeeper, positionLine, positions, type Position } from './types'

// Penalties are in rating points, so they compete directly with the strength gap.
export const LINE_POSITION_PENALTY = 0.16
export const EXACT_POSITION_PENALTY = 0.08
export const SHAPE_PENALTY = 0.06
export const SECONDARY_ROLE_COST = 0.05
// A field player in goal is usually a weaker keeper than the rival's: he counts this fraction below him.
export const STAND_IN_KEEPER_DISCOUNT = 0.1

export type LineupMember = { preferredPosition?: Position; secondaryPosition?: Position; rating?: number }
export type LineupRole = { position: Position; source: 'primary' | 'secondary' }
export type Lineup = (LineupRole | undefined)[]
export type TeamLineups = { lineups: readonly [Lineup, Lineup]; penalty: number }

const outfieldLines = ['defence', 'midfield', 'attack'] as const
const outfieldPositions = positions.filter((position) => !isGoalkeeper(position))
const outfieldIndex = new Map<Position, number>(outfieldPositions.map((position, index) => [position, index]))
const lineOf = outfieldPositions.map((position) => outfieldLines.indexOf(positionLine[position] as typeof outfieldLines[number]))
const EPSILON = 0.000001

const role = (member: LineupMember, source: LineupRole['source']): LineupRole | undefined => {
  const position = source === 'primary' ? member.preferredPosition : member.secondaryPosition
  return position && { position, source }
}

// Distance between a team's line counts and the most even split of the same outfield players.
const shapeDeviation = (first: number, second: number, third: number) => {
  const outfield = first + second + third
  const base = Math.floor(outfield / 3)
  const extra = outfield % 3
  const high = Math.max(first, second, third)
  const low = Math.min(first, second, third)
  const middle = outfield - high - low
  return Math.abs(high - base - Number(extra > 0)) + Math.abs(middle - base - Number(extra > 1)) + Math.abs(low - base)
}

// Penalty from per-position outfield counts; allocation-light because it runs inside the split search.
const countsPenalty = (one: readonly number[], two: readonly number[], secondary: number) => {
  let oneDefence = 0, oneMidfield = 0, oneAttack = 0, twoDefence = 0, twoMidfield = 0, twoAttack = 0, byPosition = 0
  for (let index = 0; index < one.length; index += 1) {
    const line = lineOf[index]
    if (line === 0) { oneDefence += one[index]; twoDefence += two[index] }
    else if (line === 1) { oneMidfield += one[index]; twoMidfield += two[index] }
    else { oneAttack += one[index]; twoAttack += two[index] }
    byPosition += Math.abs(one[index] - two[index])
  }
  // Squared line gaps make lopsided match-ups (5 defenders against 5 forwards) far worse than small ones.
  const byLine = (oneDefence - twoDefence) ** 2 + (oneMidfield - twoMidfield) ** 2 + (oneAttack - twoAttack) ** 2
  const shape = shapeDeviation(oneDefence, oneMidfield, oneAttack) + shapeDeviation(twoDefence, twoMidfield, twoAttack)
  return byLine * LINE_POSITION_PENALTY + byPosition * EXACT_POSITION_PENALTY + shape * SHAPE_PENALTY + secondary * SECONDARY_ROLE_COST
}

const isOutfieldSecondary = (entry: LineupRole | undefined) => entry?.source === 'secondary' && !isGoalkeeper(entry.position)

const countLineup = (lineup: Lineup) => {
  const counts = outfieldPositions.map(() => 0)
  for (const entry of lineup) {
    const index = entry && outfieldIndex.get(entry.position)
    if (index !== undefined) counts[index] += 1
  }
  return counts
}

export function lineupPenalty(one: Lineup, two: Lineup) {
  const secondary = [...one, ...two].filter(isOutfieldSecondary).length
  return countsPenalty(countLineup(one), countLineup(two), secondary)
}

const keepers = (lineup: Lineup) => lineup.filter((entry) => entry && isGoalkeeper(entry.position)).length
const primaryLineup = (team: readonly LineupMember[], standIn?: number): Lineup =>
  team.map((member, index) => role(member, index === standIn ? 'secondary' : 'primary'))

// A team without a primary keeper puts one secondary keeper in goal: the one whose absence from the field
// hurts the lines least, then the lower-rated one so stronger field players stay outfield.
const chooseStandIn = (team: readonly LineupMember[], opponent: Lineup) => {
  if (team.some(({ preferredPosition }) => isGoalkeeper(preferredPosition))) return undefined
  let best: { index: number; penalty: number; rating: number } | undefined
  team.forEach((member, index) => {
    if (!isGoalkeeper(member.secondaryPosition)) return
    const penalty = lineupPenalty(primaryLineup(team, index), opponent)
    const rating = member.rating ?? 0
    if (!best || penalty < best.penalty - EPSILON || (Math.abs(penalty - best.penalty) <= EPSILON && rating < best.rating)) best = { index, penalty, rating }
  })
  return best?.index
}

type Flip = { side: number; index: number; primary: number; secondary: number; keeper: boolean; onSecondary: boolean }
const lineIndex = (position: number) => position < 0 ? -1 : lineOf[position]

export function assignLineups(one: readonly LineupMember[], two: readonly LineupMember[]): TeamLineups {
  const teams = [one, two] as const
  const standIns = [chooseStandIn(one, primaryLineup(two)), chooseStandIn(two, primaryLineup(one))]
  const lineups = [primaryLineup(one, standIns[0]), primaryLineup(two, standIns[1])] as [Lineup, Lineup]
  const counts = [countLineup(lineups[0]), countLineup(lineups[1])]
  const keeperCounts = [keepers(lineups[0]), keepers(lineups[1])]
  // Members who could swap between an outfield secondary role and their primary role (outfield or keeper).
  const flips: Flip[] = teams.flatMap((team, side) => team.flatMap((member, index) =>
    index !== standIns[side] && member.preferredPosition && member.secondaryPosition && !isGoalkeeper(member.secondaryPosition)
      ? [{ side, index, primary: outfieldIndex.get(member.preferredPosition) ?? -1, secondary: outfieldIndex.get(member.secondaryPosition)!,
        keeper: isGoalkeeper(member.preferredPosition), onSecondary: false }] : []))
  let secondary = 0
  let penalty = countsPenalty(counts[0], counts[1], secondary)
  if (!flips.length) return { lineups, penalty }

  const toggle = (flip: Flip) => {
    const [from, to] = flip.onSecondary ? [flip.secondary, flip.primary] : [flip.primary, flip.secondary]
    const side = counts[flip.side]
    if (from >= 0) side[from] -= 1
    if (to >= 0) side[to] += 1
    if (flip.keeper) keeperCounts[flip.side] += flip.onSecondary ? 1 : -1
    secondary += flip.onSecondary ? -1 : 1
    flip.onSecondary = !flip.onSecondary
  }
  const allowed = (flip: Flip) => flip.onSecondary || !flip.keeper || keeperCounts[flip.side] >= 2
  const lines = (flip: Flip) => flip.onSecondary
    ? [lineOf[flip.secondary], lineIndex(flip.primary)] : [lineIndex(flip.primary), lineOf[flip.secondary]]

  // Greedy moves between primary and secondary roles: one flip, or a mirrored flip in each team (same
  // line change) so symmetric fixes are reachable. Every accepted move strictly lowers the penalty.
  for (;;) {
    let best: { move: Flip[]; penalty: number } | undefined
    const consider = (move: Flip[]) => {
      for (const flip of move) toggle(flip)
      const candidate = countsPenalty(counts[0], counts[1], secondary)
      for (const flip of move) toggle(flip)
      if (candidate < (best?.penalty ?? penalty) - EPSILON) best = { move, penalty: candidate }
    }
    for (const flip of flips) if (allowed(flip)) consider([flip])
    for (const first of flips) {
      if (first.side !== 0 || !allowed(first)) continue
      const [firstFrom, firstTo] = lines(first)
      for (const second of flips) {
        if (second.side !== 1 || !allowed(second)) continue
        const [secondFrom, secondTo] = lines(second)
        if (firstFrom === secondFrom && firstTo === secondTo) consider([first, second])
      }
    }
    if (!best) break
    for (const flip of best.move) toggle(flip)
    penalty = best.penalty
  }
  for (const flip of flips) lineups[flip.side][flip.index] = role(teams[flip.side][flip.index], flip.onSecondary ? 'secondary' : 'primary')
  return { lineups, penalty }
}

export const standInIndex = (lineup: Lineup) =>
  lineup.findIndex((entry) => entry?.source === 'secondary' && isGoalkeeper(entry.position))

export const primaryKeeperRating = (team: readonly LineupMember[], lineup: Lineup) => {
  const ratings = team.flatMap((member, index) =>
    lineup[index]?.source === 'primary' && isGoalkeeper(lineup[index]!.position) && member.rating !== undefined ? [member.rating] : [])
  return ratings.length ? Math.max(...ratings) : undefined
}

export const medianRating = (ratings: readonly number[]) => {
  if (!ratings.length) return 0
  const sorted = [...ratings].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

// A field player in goal is not judged by his field rating: a percentage below the rival keeper, or mid-table without one.
export const standInKeeperRating = (opponentKeeperRating: number | undefined, callupMedian: number) =>
  opponentKeeperRating === undefined ? callupMedian : opponentKeeperRating * (1 - STAND_IN_KEEPER_DISCOUNT)
