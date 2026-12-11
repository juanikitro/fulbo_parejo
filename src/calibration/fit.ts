// Coarse grid search of the margin-model constants by walk-forward predictive log-likelihood.
import { addSums, emptySums, evaluate, toMetrics } from './evaluate.ts'
import type { Metrics, Sums } from './evaluate.ts'
import type { ExportData } from './exportFormat.ts'
import { DEFAULT_CONSTANTS } from './model.ts'
import type { RatingConstants } from './model.ts'

export interface Grid {
  sigma0: number[]
  goalsPerPoint: number[]
  marginNoise: number[]
  drift: number[]
  assessNoise: number[]
}

/** Every axis contains the shipped default. */
export const GRIDS: Record<'coarse' | 'fine', Grid> = {
  coarse: {
    sigma0: [6, 8, 10, 13, 16],
    goalsPerPoint: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3],
    marginNoise: [1.5, 2, 2.5, 3, 3.5, 4],
    drift: [0, 0.5, 1, 2, 3],
    assessNoise: [2.5, 5, 7.5, 10, 15],
  },
  fine: {
    sigma0: [5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20],
    goalsPerPoint: [0.05, 0.075, 0.1, 0.125, 0.15, 0.175, 0.2, 0.225, 0.25, 0.3],
    marginNoise: [1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.5, 4],
    drift: [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3],
    assessNoise: [2.5, 4, 5, 6, 7.5, 10, 15],
  },
}

export interface Candidate {
  constants: RatingConstants
  metrics: Metrics
}

export type AssessmentFit =
  | { status: 'fitted'; value: number; metrics: Metrics }
  | { status: 'not-fittable'; reason: string }

export interface FitReport {
  best: Candidate
  defaults: Candidate
  /** best.logLik - defaults.logLik (>= 0 when defaults are on the grid). */
  deltaLogLik: number
  assessNoise: AssessmentFit
  evaluations: number
  /** Whether the shipped defaults lie within one grid step of the fitted value, per parameter. */
  defaultsWithinOneStep: { sigma0: boolean; goalsPerPoint: boolean; marginNoise: boolean; drift: boolean }
  grid: Grid
}

export interface FitOptions {
  grid?: Grid
  burnIn?: number
  base?: RatingConstants
}

/** The grid fits one global σ₀, so per-player prior sds in the data are ignored. */
function withoutPriors(data: ExportData): ExportData {
  return { ...data, players: data.players.map((p) => ({ ...p, priorSd: null })) }
}

function pooled(datasets: ExportData[], constants: RatingConstants, burnIn: number): Metrics {
  const total: Sums = datasets.reduce((acc, d) => addSums(acc, evaluate(d, constants, { burnIn }).sums), emptySums())
  return toMetrics(total)
}

function nearestIndex(axis: number[], value: number): number {
  let best = 0
  axis.forEach((v, i) => {
    if (Math.abs(v - value) < Math.abs(axis[best] - value)) best = i
  })
  return best
}

export function withinOneStep(axis: number[], fitted: number, target: number): boolean {
  return Math.abs(nearestIndex(axis, fitted) - nearestIndex(axis, target)) <= 1
}

/** Fits pooled over one or more rosters. */
export function fit(input: ExportData | ExportData[], options: FitOptions = {}): FitReport {
  const datasets = (Array.isArray(input) ? input : [input]).map(withoutPriors)
  const grid = options.grid ?? GRIDS.coarse
  const burnIn = options.burnIn ?? 0
  const base = options.base ?? DEFAULT_CONSTANTS

  const defaults: Candidate = { constants: base, metrics: pooled(datasets, base, burnIn) }
  let best = defaults
  let evaluations = 1
  for (const priorSd of grid.sigma0) {
    for (const goalsPerPoint of grid.goalsPerPoint) {
      for (const marginNoise of grid.marginNoise) {
        for (const drift of grid.drift) {
          const constants = { ...base, priorSd, goalsPerPoint, marginNoise, drift }
          const metrics = pooled(datasets, constants, burnIn)
          evaluations++
          if (metrics.logLik > best.metrics.logLik) best = { constants, metrics }
        }
      }
    }
  }

  let assessNoise: AssessmentFit = {
    status: 'not-fittable',
    reason: 'not fittable from this data: the timeline has no assessments',
  }
  if (datasets.some((d) => d.timeline.some((e) => e.kind === 'assessment'))) {
    let top: { value: number; metrics: Metrics } | null = null
    for (const value of grid.assessNoise) {
      const metrics = pooled(datasets, { ...best.constants, assessNoise: value }, burnIn)
      evaluations++
      if (!top || metrics.logLik > top.metrics.logLik) top = { value, metrics }
    }
    if (top) assessNoise = { status: 'fitted', value: top.value, metrics: top.metrics }
  }

  const c = best.constants
  return {
    best,
    defaults,
    deltaLogLik: best.metrics.logLik - defaults.metrics.logLik,
    assessNoise,
    evaluations,
    defaultsWithinOneStep: {
      sigma0: withinOneStep(grid.sigma0, c.priorSd, base.priorSd),
      goalsPerPoint: withinOneStep(grid.goalsPerPoint, c.goalsPerPoint, base.goalsPerPoint),
      marginNoise: withinOneStep(grid.marginNoise, c.marginNoise, base.marginNoise),
      drift: withinOneStep(grid.drift, c.drift, base.drift),
    },
    grid,
  }
}
