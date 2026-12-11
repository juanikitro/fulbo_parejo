import { describe, expect, it } from 'vitest'
import { evaluate, gaussianLogLik, normalCdf } from './evaluate.ts'
import type { ExportData, MatchEvent } from './exportFormat.ts'
import { DEFAULT_CONSTANTS } from './model.ts'
import { generateRoster } from './synthetic.ts'

const ids = ['a', 'b', 'c', 'd'].map((x, i) => `${x}0000000-0000-4000-8000-00000000000${i + 1}`)
const players = ids.map((id) => ({ id, seed: 50, priorSd: 10, base: 50 }))
const m = (order: number, outcome: MatchEvent['outcome'], gd: number | null): MatchEvent => ({
  kind: 'match',
  order,
  teamOne: [{ id: ids[0], performance: 0 }, { id: ids[1], performance: 0 }],
  teamTwo: [{ id: ids[2], performance: 0 }, { id: ids[3], performance: 0 }],
  outcome,
  goalDifference: gd,
})
const mk = (...timeline: MatchEvent[]): ExportData => ({ scale: 100, players, timeline })

describe('walk-forward evaluation', () => {
  it('scores each match with the distribution from before it, never with its own result', () => {
    const run = (last: MatchEvent) => evaluate(mk(m(1, 'team_one', 2), m(2, 'team_one', 1), last), DEFAULT_CONSTANTS, { keepPredictions: true })
    const small = run(m(3, 'team_one', 1))
    const huge = run(m(3, 'team_two', 6))
    // Predictions for matches 1-3 cannot depend on match 3's result.
    expect(huge.predictions).toEqual(small.predictions.map((p) => (p.order === 3 ? { ...p, observed: -6 } : p)))
    // The first match is scored against the pure prior: analytic variance, zero mean.
    const first = small.predictions[0]
    expect(first.mean).toBe(0)
    expect(first.variance).toBeCloseTo(6.25 + 4 * 0.075 ** 2 * 101, 12)
    // ...so the total log-likelihood differs between the two data sets only through match 3's own observation.
    const expectedDiff = gaussianLogLik(-6, small.predictions[2].mean, small.predictions[2].variance) - gaussianLogLik(1, small.predictions[2].mean, small.predictions[2].variance)
    expect(huge.sums.sumLogLik - small.sums.sumLogLik).toBeCloseTo(expectedDiff, 10)
  })

  it('honours the burn-in and handles unknown margins and draws', () => {
    const full = evaluate(mk(m(1, 'team_one', null), m(2, 'draw', 0), m(3, 'team_two', 2)))
    expect(full.sums.scored).toBe(3)
    expect(full.sums.nSign).toBe(1)
    expect(full.sums.nMargin).toBe(2)
    const burned = evaluate(mk(m(1, 'team_one', null), m(2, 'draw', 0), m(3, 'team_two', 2)), DEFAULT_CONSTANTS, { burnIn: 2 })
    expect(burned.sums.scored).toBe(1)
    expect(burned.sums.nSign).toBe(0)
    // Equal priors: P(team_one) = 0.5 for the first, unknown-margin match.
    expect(full.sums.sumSignLogProb).toBeCloseTo(Math.log(0.5), 6)
  })

  it('computes a proper 3-way Brier score and a sane normal CDF', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7)
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4)
    const r = evaluate(mk(m(1, 'team_one', 2)))
    const sd = Math.sqrt(6.25 + 4 * 0.075 ** 2 * 101)
    const pTwo = normalCdf(-0.5 / sd)
    const pDraw = normalCdf(0.5 / sd) - pTwo
    expect(r.metrics.brier).toBeCloseTo((1 - pTwo - pDraw - 1) ** 2 + pDraw ** 2 + pTwo ** 2, 6)
    expect(r.metrics.mae).toBeCloseTo(2, 12)
  })

  it('reports RMSE against the true skills on synthetic data', () => {
    const roster = generateRoster({ seed: 5, matches: 80 })
    const r = evaluate(roster.data, DEFAULT_CONSTANTS, { trueSkills: roster.trueSkills })
    expect(r.metrics.rmse).toBeGreaterThan(0)
    expect(r.metrics.rmse).toBeLessThan(15)
  })
})
