import type { HistoryEntry } from '../lib/repository'
import type { PerformanceRating } from './elo'

// Mirrors rating_replay_timeline (supabase/migrations/20261211210000_incremental_rating_replay.sql)
// on the single 100-point scale. Keep these in step with the SQL constants.
const GOALS_PER_POINT = 0.15
const UNKNOWN_MARGIN = 1.5
export const MARGIN_CLAMP = 6
const PERF_STEP = 1
const PERF_VAR = 6 ** 2

export type PlayerRatingChange = {
  playerId: string
  playerName: string
  team: 1 | 2
  performanceRating: PerformanceRating
  /** Whole change of the match (rating_offset). */
  total: number
  /** Share of the performance vote: centred within the team, so a team's shares add up to zero. */
  fromPerformance: number
  /** Everything else: the result against the expected margin, spread by each player's uncertainty and past links. */
  fromResult: number
}

export type MatchRatingExplanation = {
  /** Goals Claro was expected to win by (negative: Oscuro favoured). */
  expectedMargin: number
  /** Margin the model used: Claro goals minus Oscuro goals, 1.5 for a win without margin, clamped to ±6. */
  actualMargin: number
  /** actualMargin - expectedMargin: positive means Claro did better than expected. */
  surprise: number
  teams: { team: 1 | 2; expectedStrength: number; players: PlayerRatingChange[] }[]
}

type Rated = { playerId: string; playerName: string; team: 1 | 2; performanceRating: PerformanceRating; total: number; prior: number; variance: number }

const average = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

// Below a quarter of a goal the prediction reads as "even": no favourite.
export const EVEN_MARGIN = 0.25

export type MatchForecast = {
  /** Mean rating per team, guests counted at the mean of the rated players. */
  strengths: [number, number]
  /** Goals Claro is expected to win by (negative: Oscuro favoured). */
  expectedMargin: number
  /** Team expected to win by at least EVEN_MARGIN, or null when even. */
  favourite: 1 | 2 | null
  /** Smallest win (goals) of the favourite, or of either team when even, that beats the prediction. */
  winToGain: number
}

/**
 * The replay's prediction for a match: 0.15 goals per point of team-mean difference.
 * Pass each team's current (pre-match) ratings and its guests per team.
 */
export function forecastMatch(teamOne: readonly number[], teamTwo: readonly number[], guests: readonly [number, number] = [0, 0]): MatchForecast {
  const guestMean = average([...teamOne, ...teamTwo])
  const strength = (ratings: readonly number[], count: number) =>
    (ratings.reduce((sum, rating) => sum + rating, 0) + count * guestMean) / (ratings.length + count)
  const strengths: [number, number] = [strength(teamOne, guests[0]), strength(teamTwo, guests[1])]
  const expectedMargin = GOALS_PER_POINT * (strengths[0] - strengths[1])
  const favourite = Math.abs(expectedMargin) < EVEN_MARGIN ? null : expectedMargin > 0 ? 1 : 2
  return { strengths, expectedMargin, favourite, winToGain: Math.floor(Math.abs(expectedMargin)) + 1 }
}

type ForecastPlayer = { id: string; kind?: 'guest' | 'roster' }

/** Forecast of a proposed match: roster players by their current rating, guests apart. Null without ratings. */
export function forecastProposal(proposal: { teamOne: { players: readonly ForecastPlayer[] }; teamTwo: { players: readonly ForecastPlayer[] } },
  ratingOf: (playerId: string) => number | undefined): MatchForecast | null {
  const split = (players: readonly ForecastPlayer[]) => {
    const rated: number[] = []
    let guests = 0
    for (const player of players) {
      if (player.kind === 'guest') { guests += 1; continue }
      const rating = ratingOf(player.id)
      if (rating === undefined) return null
      rated.push(rating)
    }
    return rated.length ? { rated, guests } : null
  }
  const one = split(proposal.teamOne.players)
  const two = split(proposal.teamTwo.players)
  return one && two ? forecastMatch(one.rated, two.rated, [one.guests, two.guests]) : null
}

function modelMargin(outcome: HistoryEntry['outcome'], goalDifference: number | null) {
  if (outcome === 'draw') return 0
  const margin = Math.min(MARGIN_CLAMP, goalDifference ? goalDifference : UNKNOWN_MARGIN)
  return outcome === 'team_one' ? margin : -margin
}

/**
 * Rebuilds why every rating moved in one match from what the replay stored:
 * the pre-match mean is rating_after - rating_offset and the vote gain uses the
 * post-match variance, exactly as the replay does. Null when a participant lacks them.
 */
export function explainMatchRatings(entry: HistoryEntry): MatchRatingExplanation | null {
  const rated: Rated[] = []
  for (const { playerId, playerName, team, offset, ratingAfter, ratingSdAfter, performanceRating } of entry.playerOffsets) {
    if (!team || typeof ratingAfter !== 'number' || typeof ratingSdAfter !== 'number') return null
    rated.push({ playerId, playerName, team, performanceRating, total: offset, prior: ratingAfter - offset, variance: ratingSdAfter ** 2 })
  }
  const byTeam = ([1, 2] as const).map((team) => rated.filter((player) => player.team === team))
  if (byTeam.some((players) => !players.length)) return null

  const guestsOf = (team: 1 | 2) => (entry.guests ?? []).filter((guest) => guest.team === team).length
  const priors = byTeam.map((players) => players.map(({ prior }) => prior))
  const { strengths, expectedMargin } = forecastMatch(priors[0], priors[1], [guestsOf(1), guestsOf(2)])
  const actualMargin = modelMargin(entry.outcome, entry.goalDifference)

  const teams = byTeam.map((players, index) => {
    const meanVote = average(players.map(({ performanceRating }) => performanceRating))
    const nudges = players.map(({ performanceRating, variance }) => variance / (variance + PERF_VAR) * PERF_STEP * (performanceRating - meanVote))
    const meanNudge = average(nudges)
    const changes = players.map(({ playerId, playerName, team, performanceRating, total }, position): PlayerRatingChange => {
      const fromPerformance = nudges[position] - meanNudge + 0 // + 0 turns -0 into 0
      return { playerId, playerName, team, performanceRating, total, fromPerformance, fromResult: total - fromPerformance }
    }).sort((one, two) => two.total - one.total)
    return { team: (index + 1) as 1 | 2, expectedStrength: strengths[index], players: changes }
  })
  return { expectedMargin, actualMargin, surprise: actualMargin - expectedMargin, teams }
}
