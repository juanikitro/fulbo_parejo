import type { ChemistryPair } from './chemistry'
import { RATING_MIN, RATING_SCALE } from './elo'
import type { Position } from './types'

/** Level bands on the 1-100 scale. The card shows the band, never the number. */
const bands = [
  { from: 90, label: 'Leyenda' },
  { from: 80, label: 'Ídolo' },
  { from: 70, label: 'Crack' },
  { from: 60, label: 'Figura' },
  { from: 50, label: 'Titular' },
  { from: 40, label: 'Picado' },
  { from: RATING_MIN, label: 'Potrero' },
] as const

export type RatingBand = { label: string; range: string; tier: number }

export function ratingBand(rating: number): RatingBand {
  const value = Math.min(RATING_SCALE, Math.max(RATING_MIN, Number.isFinite(rating) ? rating : RATING_MIN))
  const index = bands.findIndex(({ from }) => value >= from)
  const { from, label } = bands[index]
  const to = index === 0 ? RATING_SCALE : bands[index - 1].from - 1
  return { label, range: `${from}–${to}`, tier: bands.length - 1 - index }
}

/** Lower bound of the rating's band (1, 40, 50 ... 90): all a linked player receives. */
export function ratingBandFrom(rating: number) {
  const band = ratingBand(rating)
  return Number(band.range.split('–')[0])
}

/** The evolution as a 0-100 shape between its own min and max, like get_my_player_card. */
export function normalizedEvolution(values: readonly number[]) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  return values.map((value) => max === min ? 50 : Math.round(((value - min) / (max - min)) * 100))
}

type Result = 'win' | 'loss' | 'draw'
type DatedResult = { createdAt: string; result: Result }
export type Streak = { result: Result; count: number }

const chronological = <T extends { createdAt: string }>(entries: readonly T[]) =>
  [...entries].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))

/** The latest run of equal results. */
export function currentStreak(history: readonly DatedResult[]): Streak | null {
  const ordered = chronological(history)
  const last = ordered.at(-1)
  if (!last) return null
  let count = 0
  for (let index = ordered.length - 1; index >= 0 && ordered[index].result === last.result; index -= 1) count += 1
  return { result: last.result, count }
}

const streakWords: Record<Result, [string, string]> = { win: ['victoria', 'victorias'], draw: ['empate', 'empates'], loss: ['derrota', 'derrotas'] }

export function formatStreak(streak: Streak | null) {
  if (!streak) return 'Sin partidos'
  const [one, many] = streakWords[streak.result]
  return streak.count === 1 ? `1 ${one}` : `${streak.count} ${many} seguidas`
}

/** Minimum shared matches before a teammate can be the card's best partner. */
export const PARTNER_MIN_MATCHES = 2

/** The teammate with the best chemistry score among pairs with enough shared matches. */
export function bestPartner(playerId: string, pairs: readonly ChemistryPair[]) {
  const candidates = [...pairs]
    .filter(({ playerIds, matches: shared }) => playerIds.includes(playerId) && shared >= PARTNER_MIN_MATCHES)
    .sort((a, b) => b.score - a.score || b.matches - a.matches)
  const best = candidates[0]
  if (!best || best.score <= 0) return null
  return { playerId: best.playerIds[0] === playerId ? best.playerIds[1] : best.playerIds[0], matches: best.matches, score: best.score }
}

export type PlayerCardModel = {
  name: string
  icon: string
  color: string
  rosterName: string
  position?: Position
  band: RatingBand
  record: Record<Result, number>
  streak: Streak | null
  partner: { name: string; matches: number } | null
  /** Rating after each match, oldest first: only the shape is drawn. */
  evolution: number[]
}

export function buildPlayerCard(input: {
  player: { id: string; name: string; icon: string; color: string; preferredPosition?: Position; learnedRating: number }
  rosterName: string
  history: readonly (DatedResult & { ratingAfter: number | null })[]
  /** Chemistry pairs of the roster (or at least every pair that includes this player). */
  chemistry: readonly ChemistryPair[]
  names: ReadonlyMap<string, string>
}): PlayerCardModel {
  const ordered = chronological(input.history)
  const record = { win: 0, draw: 0, loss: 0 }
  for (const entry of ordered) record[entry.result] += 1
  const partner = bestPartner(input.player.id, input.chemistry)
  const partnerName = partner && input.names.get(partner.playerId)
  return {
    name: input.player.name,
    icon: input.player.icon,
    color: input.player.color,
    rosterName: input.rosterName,
    position: input.player.preferredPosition,
    band: ratingBand(input.player.learnedRating),
    record,
    streak: currentStreak(ordered),
    partner: partner && partnerName ? { name: partnerName, matches: partner.matches } : null,
    evolution: ordered.flatMap(({ ratingAfter }) => typeof ratingAfter === 'number' ? [ratingAfter] : []),
  }
}
