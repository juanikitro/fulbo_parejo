// Walk-forward evaluation: every match is scored by the predictive distribution
// computed BEFORE the match is applied, so a match never explains itself.
import type { ExportData, MatchEvent } from './exportFormat.ts'
import { DEFAULT_CONSTANTS, applyEvent, createState, isUnknownMargin, observedMargin, predictMatch, summarize } from './model.ts'
import type { RatingConstants } from './model.ts'

/** Standard normal CDF (Numerical Recipes erfc, fractional error below 1.2e-7). */
export function normalCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2
  const t = 1 / (1 + 0.5 * z)
  const poly =
    -z * z -
    1.26551223 +
    t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
  const erfc = t * Math.exp(poly)
  return x >= 0 ? 1 - erfc / 2 : erfc / 2
}

export function gaussianLogLik(y: number, mean: number, variance: number): number {
  return -0.5 * Math.log(2 * Math.PI * variance) - (y - mean) ** 2 / (2 * variance)
}

export interface Prediction {
  order: number
  mean: number
  variance: number
  observed: number
  scored: boolean
}

export interface Sums {
  matches: number
  scored: number
  /** Matches with a known margin (and draws) contributing to log-likelihood and MAE. */
  nMargin: number
  sumLogLik: number
  sumAbsError: number
  /** Decided matches without a goal difference: log-probability of the sign. */
  nSign: number
  sumSignLogProb: number
  sumBrier: number
  sumSqSkill: number
  nSkill: number
}

export interface Metrics {
  scored: number
  /** Mean Gaussian log-likelihood of the observed margin (known-margin matches and draws). */
  logLik: number
  /** Mean log-probability of the winning side for wins without goal difference. */
  signLogProb: number
  nSign: number
  /** Mean 3-way Brier score (draw when |margin| < 0.5). */
  brier: number
  /** Mean absolute error of the goal difference. */
  mae: number
  /** RMSE of final means against the true skills (synthetic data only). */
  rmse: number | null
}

export interface EvalOptions {
  /** Matches skipped from scoring (still applied to the state). */
  burnIn?: number
  trueSkills?: Record<string, number>
  keepPredictions?: boolean
}

export interface EvalResult {
  sums: Sums
  metrics: Metrics
  predictions: Prediction[]
}

export function emptySums(): Sums {
  return { matches: 0, scored: 0, nMargin: 0, sumLogLik: 0, sumAbsError: 0, nSign: 0, sumSignLogProb: 0, sumBrier: 0, sumSqSkill: 0, nSkill: 0 }
}

export function toMetrics(s: Sums): Metrics {
  return {
    scored: s.scored,
    logLik: s.nMargin ? s.sumLogLik / s.nMargin : NaN,
    signLogProb: s.nSign ? s.sumSignLogProb / s.nSign : NaN,
    nSign: s.nSign,
    brier: s.scored ? s.sumBrier / s.scored : NaN,
    mae: s.nMargin ? s.sumAbsError / s.nMargin : NaN,
    rmse: s.nSkill ? Math.sqrt(s.sumSqSkill / s.nSkill) : null,
  }
}

export function addSums(a: Sums, b: Sums): Sums {
  return {
    matches: a.matches + b.matches,
    scored: a.scored + b.scored,
    nMargin: a.nMargin + b.nMargin,
    sumLogLik: a.sumLogLik + b.sumLogLik,
    sumAbsError: a.sumAbsError + b.sumAbsError,
    nSign: a.nSign + b.nSign,
    sumSignLogProb: a.sumSignLogProb + b.sumSignLogProb,
    sumBrier: a.sumBrier + b.sumBrier,
    sumSqSkill: a.sumSqSkill + b.sumSqSkill,
    nSkill: a.nSkill + b.nSkill,
  }
}

function brier3(mean: number, variance: number, outcome: MatchEvent['outcome']): number {
  const sd = Math.sqrt(variance)
  const pTwo = normalCdf((-0.5 - mean) / sd)
  const pDraw = normalCdf((0.5 - mean) / sd) - pTwo
  const pOne = 1 - pTwo - pDraw
  return (pOne - +(outcome === 'team_one')) ** 2 + (pDraw - +(outcome === 'draw')) ** 2 + (pTwo - +(outcome === 'team_two')) ** 2
}

export function evaluate(
  data: ExportData,
  constants: RatingConstants = DEFAULT_CONSTANTS,
  options: EvalOptions = {},
): EvalResult {
  const burnIn = options.burnIn ?? 0
  const state = createState(data, constants)
  const sums = emptySums()
  const predictions: Prediction[] = []
  const events = [...data.timeline].sort((a, b) => a.order - b.order)
  let seen = 0
  for (const event of events) {
    if (event.kind === 'match') {
      // Predict first, using only what happened before this match.
      const { mean, variance } = predictMatch(state, event)
      const y = observedMargin(event, constants, data.scale)
      const scored = seen >= burnIn
      seen++
      sums.matches++
      if (scored) {
        sums.scored++
        sums.sumBrier += brier3(mean, variance, event.outcome)
        if (isUnknownMargin(event)) {
          const pOne = 1 - normalCdf((0 - mean) / Math.sqrt(variance))
          sums.nSign++
          sums.sumSignLogProb += Math.log(Math.max(event.outcome === 'team_one' ? pOne : 1 - pOne, 1e-300))
        } else {
          sums.nMargin++
          sums.sumLogLik += gaussianLogLik(y, mean, variance)
          sums.sumAbsError += Math.abs(y - mean)
        }
      }
      if (options.keepPredictions) predictions.push({ order: event.order, mean, variance, observed: y, scored })
    }
    applyEvent(state, event)
  }
  if (options.trueSkills) {
    for (const p of summarize(state)) {
      const truth = options.trueSkills[p.id]
      if (truth !== undefined) {
        sums.sumSqSkill += (p.mean - truth) ** 2
        sums.nSkill++
      }
    }
  }
  return { sums, metrics: toMetrics(sums), predictions }
}
