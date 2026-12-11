import { RATING_MIN, RATING_SCALE } from './elo'

export function parseInitialRating(draft: string): number | null {
  if (!draft.trim()) return null
  const rating = Number(draft)
  return Number.isFinite(rating) && rating >= RATING_MIN && rating <= RATING_SCALE ? rating : null
}

// Send intent rather than the editor's stale copy of the base.
export const requestedBaseRating = (rating: number, startingBase: number): number | null =>
  rating === startingBase ? null : rating

export type RatingPrior = { mean: number; sd: number }
export type PriorConfidence = 'low' | 'medium' | 'high'

const round2 = (value: number) => Math.round(value * 100) / 100
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const prior = (mean: number, sd: number, scale: number): RatingPrior => ({ mean: round2(clamp(mean, 0, scale)), sd: round2(sd) })

const confidenceSd: Record<PriorConfidence, number> = { low: 0.15, medium: 0.1, high: 0.06 }

export const defaultPriorSd = (scale: number) => round2(0.1 * scale)
export const assessmentSd = (scale: number) => round2(0.05 * scale)

export const priorFromNumber = (value: number, confidence: PriorConfidence, scale: number): RatingPrior =>
  prior(value, scale * confidenceSd[confidence], scale)

// `above`: rating of a player he plays better than (lower bound). `below`: one he plays worse than (upper bound).
export function priorFromAnchors({ above, below }: { above?: number; below?: number }, scale: number): RatingPrior | null {
  if (above !== undefined && below !== undefined) {
    if (above > below) return null
    return prior((above + below) / 2, Math.max((below - above) / 2, 0.03 * scale), scale)
  }
  if (above !== undefined) return prior(above + 0.05 * scale, 0.08 * scale, scale)
  if (below !== undefined) return prior(below - 0.05 * scale, 0.08 * scale, scale)
  return null
}

export function priorFromVotes(votes: readonly number[], rosterMean: number, scale: number): RatingPrior {
  const k = votes.length
  if (k === 0) return prior(rosterMean, defaultPriorSd(scale), scale)
  const average = votes.reduce((sum, vote) => sum + vote, 0) / k
  const mean = (k * average + rosterMean) / (k + 1)
  const variance = k >= 2 ? votes.reduce((sum, vote) => sum + (vote - average) ** 2, 0) / (k - 1) : (0.1 * scale) ** 2
  const sd = clamp(Math.sqrt(variance / k + (0.04 * scale) ** 2), 0.03 * scale, 0.15 * scale)
  return prior(mean, sd, scale)
}

export const certaintyLabel = (sd: number, scale: number) => {
  const ratio = sd / scale
  return ratio > 0.08 ? 'Recién llegado' : ratio > 0.05 ? 'Ajustando' : 'Confiable'
}

export const certaintyLevel = (sd: number, scale: number): 'high' | 'mid' | 'low' => {
  const label = certaintyLabel(sd, scale)
  return label === 'Confiable' ? 'high' : label === 'Ajustando' ? 'mid' : 'low'
}

export type PriorMode = 'number' | 'compare' | 'votes'
export type PriorInput = {
  mode: PriorMode
  value: number | null
  confidence: PriorConfidence
  above?: number
  below?: number
  votes: readonly number[]
}

// The starting rating and uncertainty a new player gets for the chosen way of estimating it.
export function resolvePrior(input: PriorInput, rosterMean: number, scale: number): RatingPrior | null {
  if (input.mode === 'number') return input.value === null ? null : priorFromNumber(input.value, input.confidence, scale)
  if (input.mode === 'compare') return input.above === undefined && input.below === undefined ? { mean: round2(clamp(rosterMean, 0, scale)), sd: defaultPriorSd(scale) } : priorFromAnchors({ above: input.above, below: input.below }, scale)
  return priorFromVotes(input.votes, rosterMean, scale)
}

export const priorHint = (sd: number, scale: number) =>
  sd / scale > 0.08 ? 'Todavía no se lo conoce: los primeros partidos lo van a ubicar rápido.' : sd / scale > 0.05 ? 'Estimación razonable: se va a ajustar con los partidos.' : 'Estimación firme: va a cambiar despacio.'
