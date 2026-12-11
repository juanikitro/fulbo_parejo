// Pure TypeScript reference implementation of fulbo_parejo.replay_roster_ratings
// (supabase/migrations/20261211100000_bayesian_ratings.sql). Same equations and
// event semantics; full covariance; players indexed by id in ascending string order.
// Offline calibration only: never imported by app code.
import type { AssessmentEvent, BaseEvent, ExportData, MatchEvent, ResetEvent, TimelineEvent } from './exportFormat.ts'

/** Constants on the 100-point scale; rating-sized ones are multiplied by scale/100. */
export interface RatingConstants {
  /** Default prior standard deviation of the seed (used when a player has none). */
  priorSd: number
  /** Goals of margin per rating point of team-mean difference. */
  goalsPerPoint: number
  /** Margin noise standard deviation, in goals (not scaled). */
  marginNoise: number
  /** Per-match form drift standard deviation. */
  drift: number
  /** Assessment observation noise standard deviation. */
  assessNoise: number
  perfStep: number
  perfNoise: number
  /** Margin used for a win with unknown goal difference, in goals (not scaled). */
  unknownMargin: number
  /** Margin clamp, in goals (not scaled). */
  marginClamp: number
}

export const DEFAULT_CONSTANTS: RatingConstants = {
  priorSd: 10,
  goalsPerPoint: 0.15,
  marginNoise: 2.5,
  drift: 1,
  assessNoise: 5,
  perfStep: 1,
  perfNoise: 6,
  unknownMargin: 1.5,
  marginClamp: 6,
}

interface Resolved {
  priorSd: number
  goalsPerPoint: number
  marginVar: number
  driftVar: number
  assessVar: number
  guestVar: number
  perfStep: number
  perfVar: number
  unknownMargin: number
  marginClamp: number
}

function resolve(c: RatingConstants, scale: number): Resolved {
  const f = scale / 100
  return {
    priorSd: c.priorSd * f,
    goalsPerPoint: c.goalsPerPoint / f,
    marginVar: c.marginNoise ** 2,
    driftVar: (c.drift * f) ** 2,
    assessVar: (c.assessNoise * f) ** 2,
    guestVar: (10 * f) ** 2,
    perfStep: c.perfStep * f,
    perfVar: (c.perfNoise * f) ** 2,
    unknownMargin: c.unknownMargin,
    marginClamp: c.marginClamp,
  }
}

export interface RatingState {
  ids: string[]
  index: Map<string, number>
  n: number
  mu: Float64Array
  /** Row-major n x n covariance. */
  P: Float64Array
  base: Float64Array
  priorVar: Float64Array
  c: Resolved
}

export function createState(
  data: Pick<ExportData, 'scale' | 'players'>,
  constants: RatingConstants = DEFAULT_CONSTANTS,
): RatingState {
  const c = resolve(constants, data.scale)
  const players = [...data.players].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const n = players.length
  const index = new Map(players.map((p, i) => [p.id, i]))
  const mu = new Float64Array(n)
  const base = new Float64Array(n)
  const priorVar = new Float64Array(n)
  const P = new Float64Array(n * n)
  players.forEach((p, i) => {
    mu[i] = p.seed
    base[i] = p.base
    priorVar[i] = (p.priorSd ?? c.priorSd) ** 2
    P[i * n + i] = priorVar[i]
  })
  return { ids: players.map((p) => p.id), index, n, mu, P, base, priorVar, c }
}

interface Participants {
  idx: number[]
  team: (1 | 2)[]
  perf: number[]
  h: number[]
  g1: number
  g2: number
  n1: number
  n2: number
}

function participants(state: RatingState, event: MatchEvent): Participants {
  const idx: number[] = []
  const team: (1 | 2)[] = []
  const perf: number[] = []
  const h: number[] = []
  const g1 = event.guestsTeamOne ?? 0
  const g2 = event.guestsTeamTwo ?? 0
  const n1 = event.teamOne.length + g1
  const n2 = event.teamTwo.length + g2
  const sides: [typeof event.teamOne, 1 | 2][] = [
    [event.teamOne, 1],
    [event.teamTwo, 2],
  ]
  for (const [members, side] of sides) {
    for (const m of members) {
      const i = state.index.get(m.id)
      if (i === undefined) throw new Error(`Unknown player ${m.id}`)
      idx.push(i)
      team.push(side)
      perf.push(m.performance)
      h.push((side === 1 ? 1 : -1) * state.c.goalsPerPoint / (side === 1 ? n1 : n2))
    }
  }
  return { idx, team, perf, h, g1, g2, n1, n2 }
}

/** Observed margin as the replay sees it: signed, unknown wins at the default, clamped. */
export function observedMargin(event: MatchEvent, constants: RatingConstants, scale = 100): number {
  const c = resolve(constants, scale)
  return observedMarginResolved(event, c)
}

function observedMarginResolved(event: MatchEvent, c: Resolved): number {
  const known = event.goalDifference !== null && event.goalDifference !== 0 ? event.goalDifference : c.unknownMargin
  const y = event.outcome === 'team_one' ? known : event.outcome === 'team_two' ? -known : 0
  return Math.max(-c.marginClamp, Math.min(c.marginClamp, y))
}

/** True when the event is a win without a known goal difference. */
export function isUnknownMargin(event: MatchEvent): boolean {
  return event.outcome !== 'draw' && (event.goalDifference === null || event.goalDifference === 0)
}

/** Predictive distribution of the margin before the match: mean h'mu, variance h'(P+drift)h + R. */
export function predictMatch(state: RatingState, event: MatchEvent): { mean: number; variance: number } {
  const { idx, h, g1, g2, n1, n2 } = participants(state, event)
  const { n, P, mu, c } = state
  let mean = 0
  let variance = c.marginVar
  for (let a = 0; a < idx.length; a++) {
    mean += h[a] * mu[idx[a]]
    variance += h[a] * h[a] * c.driftVar
    for (let b = 0; b < idx.length; b++) variance += h[a] * h[b] * P[idx[a] * n + idx[b]]
  }
  if (g1 + g2 > 0) {
    mean += guestMean(state, idx) * c.goalsPerPoint * (g1 / n1 - g2 / n2)
    variance += c.guestVar * c.goalsPerPoint ** 2 * (g1 / n1 ** 2 + g2 / n2 ** 2)
  }
  return { mean, variance }
}

/** Guests are marginalised: their expected strength is the participants' mean before the match. */
function guestMean(state: RatingState, idx: number[]): number {
  return idx.reduce((s, i) => s + state.mu[i], 0) / idx.length
}

function observe(state: RatingState, pht: Float64Array, residual: number, s: number): void {
  const { n, P, mu } = state
  const touched: number[] = []
  for (let k = 0; k < n; k++) if (pht[k] !== 0) touched.push(k)
  for (const k of touched) {
    mu[k] += (pht[k] * residual) / s
    for (const l of touched) P[k * n + l] -= (pht[k] * pht[l]) / s
  }
}

function applyAssessment(state: RatingState, e: AssessmentEvent): void {
  const i = state.index.get(e.playerId)
  if (i === undefined) return
  const { n, P, mu, c } = state
  const pht = new Float64Array(n)
  for (let k = 0; k < n; k++) pht[k] = P[k * n + i]
  observe(state, pht, e.rating - mu[i], P[i * n + i] + c.assessVar)
}

function applyReset(state: RatingState, e: ResetEvent): void {
  const i = state.index.get(e.playerId)
  if (i === undefined) return
  const { n, P } = state
  state.mu[i] = state.base[i]
  for (let k = 0; k < n; k++) {
    P[i * n + k] = 0
    P[k * n + i] = 0
  }
  P[i * n + i] = state.priorVar[i]
}

function applyBase(state: RatingState, e: BaseEvent): void {
  const i = state.index.get(e.playerId)
  if (i === undefined) return
  state.base[i] = e.after
  state.mu[i] += e.after - e.before
}

function applyMatch(state: RatingState, e: MatchEvent): void {
  const { idx, team, perf, h, g1, g2, n1, n2 } = participants(state, e)
  const { n, P, mu, c } = state
  if (e.teamOne.length === 0 || e.teamTwo.length === 0) throw new Error('Match without complete teams')

  const gMean = g1 + g2 > 0 ? guestMean(state, idx) : 0
  let pred = 0
  for (let a = 0; a < idx.length; a++) {
    P[idx[a] * n + idx[a]] += c.driftVar
    pred += h[a] * mu[idx[a]]
  }
  if (g1 + g2 > 0) pred += gMean * c.goalsPerPoint * (g1 / n1 - g2 / n2)
  const y = observedMarginResolved(e, c)

  const pht = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    let s = 0
    for (let a = 0; a < idx.length; a++) s += P[k * n + idx[a]] * h[a]
    pht[k] = s
  }
  let s = c.marginVar
  if (g1 + g2 > 0) s += c.guestVar * c.goalsPerPoint ** 2 * (g1 / n1 ** 2 + g2 / n2 ** 2)
  for (let a = 0; a < idx.length; a++) s += h[a] * pht[idx[a]]
  observe(state, pht, y - pred, s)

  // Performance votes: centred per team, then re-centred after weighting.
  const teamMean = (values: number[], side: 1 | 2): number => {
    let sum = 0
    let count = 0
    for (let a = 0; a < values.length; a++) {
      if (team[a] === side) {
        sum += values[a]
        count++
      }
    }
    return sum / count
  }
  const mean1 = teamMean(perf, 1)
  const mean2 = teamMean(perf, 2)
  const nudge = idx.map((i, a) => {
    const gain = P[i * n + i] / (P[i * n + i] + c.perfVar)
    return gain * c.perfStep * (perf[a] - (team[a] === 1 ? mean1 : mean2))
  })
  const nudge1 = teamMean(nudge, 1)
  const nudge2 = teamMean(nudge, 2)
  idx.forEach((i, a) => {
    mu[i] += nudge[a] - (team[a] === 1 ? nudge1 : nudge2)
  })
}

export function applyEvent(state: RatingState, event: TimelineEvent): void {
  switch (event.kind) {
    case 'match':
      return applyMatch(state, event)
    case 'assessment':
      return applyAssessment(state, event)
    case 'base':
      return applyBase(state, event)
    case 'reset':
      return applyReset(state, event)
  }
}

export function replay(data: ExportData, constants: RatingConstants = DEFAULT_CONSTANTS): RatingState {
  const state = createState(data, constants)
  const events = [...data.timeline].sort((a, b) => a.order - b.order)
  for (const event of events) applyEvent(state, event)
  return state
}

export function summarize(state: RatingState): { id: string; mean: number; sd: number }[] {
  return state.ids.map((id, i) => ({ id, mean: state.mu[i], sd: Math.sqrt(state.P[i * state.n + i]) }))
}
