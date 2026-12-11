import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { parseExport } from './exportFormat.ts'
import type { ExportData, MatchEvent } from './exportFormat.ts'
import { DEFAULT_CONSTANTS, applyEvent, createState, predictMatch, replay, summarize } from './model.ts'

const A = 'a0000000-0000-4000-8000-000000000001'
const B = 'a0000000-0000-4000-8000-000000000002'
const C = 'a0000000-0000-4000-8000-000000000003'
const D = 'a0000000-0000-4000-8000-000000000004'

const players = (ids: string[], seed = 50, priorSd: number | null = 10) =>
  ids.map((id) => ({ id, seed, priorSd, base: seed }))
const member = (id: string, performance = 0) => ({ id, performance })

const match2v2 = (outcome: MatchEvent['outcome'], goalDifference: number | null, order = 1, perf = [0, 0, 0, 0]): MatchEvent => ({
  kind: 'match',
  order,
  teamOne: [member(A, perf[0]), member(B, perf[1])],
  teamTwo: [member(C, perf[2]), member(D, perf[3])],
  outcome,
  goalDifference,
})

const data = (timeline: ExportData['timeline'], ids = [A, B, C, D]): ExportData => ({
  scale: 100,
  players: players(ids),
  timeline,
})

describe('reference model', () => {
  it('matches the closed-form update of a single 2v2 match', () => {
    const state = replay(data([match2v2('team_one', 2)]))
    // Independent closed form: P = 100 + drift 1, h = +-0.15/2, R = 2.5^2, margin 2, prediction 0.
    const p = 101
    const h = 0.075
    const s = 6.25 + 4 * h * h * p
    const gain = (p * h) / s
    const sums = summarize(state)
    expect(sums[0].mean).toBeCloseTo(50 + gain * 2, 10)
    expect(sums[1].mean).toBeCloseTo(50 + gain * 2, 10)
    expect(sums[2].mean).toBeCloseTo(50 - gain * 2, 10)
    expect(sums[0].sd).toBeCloseTo(Math.sqrt(p - (p * h) ** 2 / s), 10)
  })

  it('keeps equal priors equal after a draw', () => {
    const sums = summarize(replay(data([match2v2('draw', null)])))
    for (const player of sums) expect(player.mean).toBeCloseTo(50, 12)
  })

  it('is zero-sum between teams with equal priors, performance votes included', () => {
    const sums = summarize(replay(data([match2v2('team_two', 3, 1, [2, -1, 0, 1])])))
    const total = sums.reduce((acc, p) => acc + (p.mean - 50), 0)
    expect(total).toBeCloseTo(0, 10)
    // Votes are centred inside each team: the better-voted teammate ends up higher.
    expect(sums[0].mean).toBeGreaterThan(sums[1].mean)
  })

  it('treats a win without goal difference as the unknown margin and clamps large margins', () => {
    const unknown = summarize(replay(data([match2v2('team_one', null)])))
    const explicit = summarize(replay(data([match2v2('team_one', 1.5)])))
    expect(unknown[0].mean).toBeCloseTo(explicit[0].mean, 12)
    const clamped = summarize(replay(data([match2v2('team_one', 40)])))
    const six = summarize(replay(data([match2v2('team_one', 6)])))
    expect(clamped[0].mean).toBeCloseTo(six[0].mean, 12)
  })

  it('applies an assessment as a scalar observation spread over correlated players', () => {
    const afterMatch = replay(data([match2v2('team_one', 2)]))
    const n = afterMatch.n
    const cov = (k: number, i: number) => afterMatch.P[k * n + i]
    const before = Array.from(afterMatch.mu)
    const withAssessment = replay(data([match2v2('team_one', 2), { kind: 'assessment', order: 2, playerId: A, rating: 70 }]))
    const s = cov(0, 0) + 25
    for (let k = 0; k < n; k++) {
      expect(withAssessment.mu[k]).toBeCloseTo(before[k] + (cov(k, 0) * (70 - before[0])) / s, 10)
    }
    // Teammate B is correlated with A through the match, opponent C in the opposite direction.
    expect(withAssessment.mu[1]).not.toBeCloseTo(before[1], 6)
  })

  it('assesses an untouched player with the textbook scalar posterior', () => {
    const state = replay(data([{ kind: 'assessment', order: 1, playerId: A, rating: 70 }]))
    expect(state.mu[0]).toBeCloseTo(50 + (100 / 125) * 20, 10)
    expect(Math.sqrt(state.P[0])).toBeCloseTo(Math.sqrt(100 - 100 ** 2 / 125), 10)
  })

  it('reset returns the mean to the current base and clears correlations', () => {
    const state = replay(
      data([
        match2v2('team_one', 3),
        { kind: 'base', order: 2, playerId: A, before: 50, after: 58 },
        { kind: 'reset', order: 3, playerId: A },
      ]),
    )
    expect(state.mu[0]).toBe(58)
    expect(state.P[0]).toBe(100)
    for (let k = 1; k < state.n; k++) {
      expect(state.P[k]).toBe(0)
      expect(state.P[k * state.n]).toBe(0)
    }
    expect(state.mu[1]).toBeGreaterThan(50)
  })

  it('shifts the mean by the same amount as a base edit', () => {
    const state = replay(data([{ kind: 'base', order: 1, playerId: B, before: 50, after: 55 }]))
    expect(state.mu[1]).toBe(55)
    expect(state.base[1]).toBe(55)
    expect(state.mu[0]).toBe(50)
  })

  it('scales rating-sized constants on the 10 scale', () => {
    const small: ExportData = { scale: 10, players: players([A, B], 5, null), timeline: [] }
    const state = createState(small)
    expect(state.P[0]).toBeCloseTo(1, 12)
    const event: MatchEvent = { kind: 'match', order: 1, teamOne: [member(A)], teamTwo: [member(B)], outcome: 'draw', goalDifference: 0 }
    // h = 0.15 / 0.1 = 1.5 per point; variance = 2.5^2 + 1.5^2 * 2 * (1 + 0.1^2 drift) = 10.795
    expect(predictMatch(state, event).variance).toBeCloseTo(6.25 + 2.25 * 2 * 1.01, 10)
  })

  it('predicts h\'mu and h\'(P + drift)h + R before the update', () => {
    const state = createState(data([]))
    state.mu[0] = 60
    const pred = predictMatch(state, match2v2('team_one', 1))
    expect(pred.mean).toBeCloseTo(0.075 * 10, 12)
    expect(pred.variance).toBeCloseTo(6.25 + 4 * 0.075 ** 2 * 101, 12)
    applyEvent(state, match2v2('team_one', 1))
    expect(state.mu[0]).not.toBe(60)
  })

  it('uses the default prior sd of 10% of the scale when none is given', () => {
    const state = createState({ scale: 100, players: players([A], 50, null) }, { ...DEFAULT_CONSTANTS, priorSd: 12 })
    expect(state.P[0]).toBe(144)
  })
})

describe('fixture equivalence with the SQL replay', () => {
  const fixture = new URL('./fixtures/sql-replay-reference.json', import.meta.url)
  const present = existsSync(fixture)
  if (!present) console.warn('sql-replay-reference.json is absent: SQL equivalence test skipped')

  it.skipIf(!present)('matches the SQL replay final means and sds within rounding (mean 1e-6, sd 1e-4)', () => {
    const fx = parseExport(JSON.parse(readFileSync(fixture, 'utf8')))
    expect(fx.expected).toBeDefined()
    const final = new Map(summarize(replay(fx)).map((p) => [p.id, p]))
    for (const expected of fx.expected!.players) {
      const got = final.get(expected.id)!
      expect(Math.abs(got.mean - expected.mean)).toBeLessThan(1e-6)
      // The DB stores sd rounded to 4 decimals (mean to 8), so sd can only agree to 5e-5.
    expect(Math.abs(got.sd - expected.sd)).toBeLessThan(1e-4)
    }
  })
})

describe('guest terms', () => {
  const withGuests = (g1: number, g2: number): MatchEvent => ({ ...match2v2('team_one', 2), guestsTeamOne: g1, guestsTeamTwo: g2 })

  it('enlarges the team sizes in the per-player weights and adds the guest mean and variance', () => {
    const state = createState(data([]))
    state.mu[0] = 60 // participants' mean = 52.5
    const g1 = 1
    const g2 = 0
    const k = 0.15
    const n1 = 3
    const n2 = 2
    const pred = predictMatch(state, withGuests(g1, g2))
    const h = [k / n1, k / n1, -k / n2, -k / n2]
    const base = h.reduce((s, hj, j) => s + hj * [60, 50, 50, 50][j], 0)
    expect(pred.mean).toBeCloseTo(base + 52.5 * k * (g1 / n1 - g2 / n2), 12)
    const guestVar = 100 * k * k * (g1 / n1 ** 2 + g2 / n2 ** 2)
    expect(pred.variance).toBeCloseTo(6.25 + h.reduce((sum, hj) => sum + hj * hj * 101, 0) + guestVar, 10)
  })

  it('updates with the closed form including the guest innovation variance', () => {
    const state = replay(data([withGuests(0, 1)]))
    const k = 0.15
    const n1 = 2
    const n2 = 3
    const p = 101
    const h = [k / n1, k / n1, -k / n2, -k / n2]
    // Named players contribute 50*(k/2*2 - k/3*2) = 2.5; the guest (mean 50) contributes -50*k/3 = -2.5.
    const pred = 50 * (h[0] + h[1] + h[2] + h[3]) + 50 * k * (0 / n1 - 1 / n2)
    const s = 6.25 + 100 * k * k * (1 / n2 ** 2) + h.reduce((acc, hj) => acc + hj * hj * p, 0)
    const sums = summarize(state)
    h.forEach((hj, j) => expect(sums[j].mean).toBeCloseTo(50 + (p * hj * (2 - pred)) / s, 10))
  })

  it('is identical to the plain model when there are no guests', () => {
    const a = summarize(replay(data([match2v2('team_one', 2)])))
    const b = summarize(replay(data([withGuests(0, 0)])))
    expect(b).toEqual(a)
  })
})
