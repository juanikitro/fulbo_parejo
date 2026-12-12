import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseExport, type MatchEvent } from '../calibration/exportFormat.ts'
import { applyEvent, createState, predictMatch } from '../calibration/model.ts'
import type { HistoryEntry } from '../lib/repository'
import { explainMatchRatings, forecastMatch, forecastProposal } from './ratingExplanation'

type Participant = HistoryEntry['playerOffsets'][number]
const participant = (playerId: string, team: 1 | 2, offset: number, ratingAfter: number | null, performanceRating: Participant['performanceRating'] = 0, ratingSdAfter: number | null = 6): Participant =>
  ({ playerId, playerName: playerId.toUpperCase(), team, offset, ratingAfter, ratingSdAfter, performanceRating })

// Priors: A 60, B 50 (Claro, mean 55) vs C 40, D 50 (Oscuro, mean 45) -> expected margin 0.15 * 10 = 1.5.
// Votes: A Muy bien (+2), B Normal (0) -> centred +1 / -1, gain 36 / (36 + 36) = 0.5 -> +0.5 / -0.5.
const entry = (overrides: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id: 'm1', createdAt: '2026-12-11T20:00:00.000Z', outcome: 'team_one', goalDifference: 1,
  playerOffsets: [
    participant('a', 1, -0.2, 59.8, 2),
    participant('b', 1, -0.8, 49.2, 0),
    participant('c', 2, 0.3, 40.3),
    participant('d', 2, 0.25, 50.25),
  ],
  ...overrides,
})

const player = (explanation: ReturnType<typeof explainMatchRatings>, playerId: string) =>
  explanation?.teams.flatMap(({ players }) => players).find((one) => one.playerId === playerId)

describe('explainMatchRatings', () => {
  it('compares the actual margin with the margin the ratings predicted', () => {
    const explanation = explainMatchRatings(entry())
    expect(explanation?.expectedMargin).toBeCloseTo(1.5, 6)
    expect(explanation?.actualMargin).toBe(1)
    expect(explanation?.surprise).toBeCloseTo(-0.5, 6)
    expect(explanation?.teams.map(({ team, expectedStrength }) => [team, expectedStrength])).toEqual([[1, 55], [2, 45]])
  })

  it('splits each change into the performance vote and the rest of the result', () => {
    const explanation = explainMatchRatings(entry())
    expect(player(explanation, 'a')).toMatchObject({ team: 1, total: -0.2, performanceRating: 2 })
    expect(player(explanation, 'a')?.fromPerformance).toBeCloseTo(0.5, 6)
    expect(player(explanation, 'a')?.fromResult).toBeCloseTo(-0.7, 6)
    expect(player(explanation, 'b')?.fromPerformance).toBeCloseTo(-0.5, 6)
    expect(player(explanation, 'b')?.fromResult).toBeCloseTo(-0.3, 6)
    expect(player(explanation, 'c')?.fromPerformance).toBe(0)
    expect(player(explanation, 'c')?.fromResult).toBeCloseTo(0.3, 6)
  })

  it('lists each team with its players sorted by total change', () => {
    const explanation = explainMatchRatings(entry())
    expect(explanation?.teams.map(({ players }) => players.map(({ playerId }) => playerId))).toEqual([['a', 'b'], ['c', 'd']])
  })

  it('uses the replay margin rules: unknown winner margin 1.5, draws 0, clamp at 6', () => {
    expect(explainMatchRatings(entry({ goalDifference: null }))?.actualMargin).toBe(1.5)
    expect(explainMatchRatings(entry({ goalDifference: 0 }))?.actualMargin).toBe(1.5)
    expect(explainMatchRatings(entry({ outcome: 'team_two', goalDifference: 2 }))?.actualMargin).toBe(-2)
    expect(explainMatchRatings(entry({ outcome: 'draw', goalDifference: 0 }))?.actualMargin).toBe(0)
    expect(explainMatchRatings(entry({ goalDifference: 9 }))?.actualMargin).toBe(6)
  })

  it('counts guests at the mean of the rated participants', () => {
    // Rated mean (55 + 45) / 2 = 50; Claro (60 + 50 + 50) / 3, Oscuro (40 + 50) / 2.
    const explanation = explainMatchRatings(entry({ guests: [{ name: 'Luz', team: 1, goals: null }, { name: 'Sin equipo', team: null, goals: null }] }))
    expect(explanation?.teams[0].expectedStrength).toBeCloseTo(160 / 3, 6)
    expect(explanation?.expectedMargin).toBeCloseTo(0.15 * (160 / 3 - 45), 6)
  })

  it('matches the replay exactly on every match of the SQL reference timeline', () => {
    // The reference model is the SQL replay in TypeScript. Replaying each match a second
    // time with every vote at 0 isolates the true vote share: votes never touch the margin update.
    const fixture = parseExport(JSON.parse(readFileSync(new URL('../calibration/fixtures/sql-replay-reference.json', import.meta.url), 'utf8')))
    const state = createState(fixture)
    let checked = 0
    for (const event of [...fixture.timeline].sort((one, two) => one.order - two.order)) {
      if (event.kind !== 'match') { applyEvent(state, event); continue }
      const before = Float64Array.from(state.mu)
      const expectedMargin = predictMatch(state, event).mean
      const withoutVotes = structuredClone(state)
      const silent = (team: MatchEvent['teamOne']) => team.map((member) => ({ ...member, performance: 0 }))
      applyEvent(withoutVotes, { ...event, teamOne: silent(event.teamOne), teamTwo: silent(event.teamTwo) })
      applyEvent(state, event)
      const members = [...event.teamOne.map((member) => [member, 1] as const), ...event.teamTwo.map((member) => [member, 2] as const)]
      const explanation = explainMatchRatings({
        id: `m${event.order}`, createdAt: '2026-12-11T20:00:00.000Z', outcome: event.outcome, goalDifference: event.goalDifference,
        playerOffsets: members.map(([{ id, performance }, team]) => {
          const index = state.index.get(id)!
          return { playerId: id, playerName: id, team, performanceRating: performance as Participant['performanceRating'],
            offset: state.mu[index] - before[index], ratingAfter: state.mu[index], ratingSdAfter: Math.sqrt(state.P[index * state.n + index]) }
        }),
        guests: [...Array.from({ length: event.guestsTeamOne ?? 0 }, () => ({ name: 'G', team: 1 as const, goals: null })),
          ...Array.from({ length: event.guestsTeamTwo ?? 0 }, () => ({ name: 'G', team: 2 as const, goals: null }))],
      })
      expect(explanation?.expectedMargin).toBeCloseTo(expectedMargin, 9)
      for (const [{ id }] of members) {
        const index = state.index.get(id)!
        expect(player(explanation, id)?.fromPerformance).toBeCloseTo(state.mu[index] - withoutVotes.mu[index], 9)
      }
      checked += 1
    }
    expect(checked).toBeGreaterThan(30)
  })

  it('cannot explain a match without stored ratings or teams', () => {
    expect(explainMatchRatings(entry({ playerOffsets: [participant('a', 1, 0.1, null), participant('c', 2, -0.1, 40)] }))).toBeNull()
    expect(explainMatchRatings(entry({ playerOffsets: [{ playerId: 'a', playerName: 'A', offset: 0.1, performanceRating: 0, ratingAfter: 50, ratingSdAfter: 5 }] }))).toBeNull()
    expect(explainMatchRatings(entry({ playerOffsets: [participant('a', 1, 0.1, 50, 1, null), participant('c', 2, -0.1, 40)] }))).toBeNull()
  })
})

describe('forecastMatch', () => {
  it('predicts the margin from the current ratings, guests at the mean of the rated players', () => {
    expect(forecastMatch([60, 50], [40, 50]).expectedMargin).toBeCloseTo(1.5, 9)
    const withGuest = forecastMatch([60, 50], [40, 50], [1, 0])
    expect(withGuest.strengths[0]).toBeCloseTo(160 / 3, 9)
    expect(withGuest.expectedMargin).toBeCloseTo(0.15 * (160 / 3 - 45), 9)
  })

  it('names the favourite and the smallest win that makes its players gain', () => {
    expect(forecastMatch([60, 50], [40, 50])).toMatchObject({ favourite: 1, winToGain: 2 })
    expect(forecastMatch([40, 40], [52, 50])).toMatchObject({ favourite: 2, winToGain: 2 })
    expect(forecastMatch([50, 51], [50, 50])).toMatchObject({ favourite: null, winToGain: 1 })
  })

  it('agrees with the breakdown of a played match', () => {
    const played = explainMatchRatings(entry())!
    expect(forecastMatch([60, 50], [40, 50]).expectedMargin).toBeCloseTo(played.expectedMargin, 9)
  })
})

describe('forecastProposal', () => {
  const ratings = new Map([['a', 60], ['b', 50], ['c', 40], ['d', 50]])
  const roster = (id: string) => ({ kind: 'roster' as const, id, name: id, icon: '⚽', color: '#000' })
  const guest = (id: string) => ({ kind: 'guest' as const, id: `guest:${id}` as const, name: id, icon: '⚽', color: '#000' })

  it('reads each roster player rating and counts guests apart', () => {
    const forecast = forecastProposal({ teamOne: { players: [roster('a'), roster('b'), guest('x')] }, teamTwo: { players: [roster('c'), roster('d')] } }, (id) => ratings.get(id))
    expect(forecast?.strengths[0]).toBeCloseTo(160 / 3, 9)
  })

  it('cannot forecast when a roster player has no rating or a team has no rated player', () => {
    expect(forecastProposal({ teamOne: { players: [roster('a'), roster('zz')] }, teamTwo: { players: [roster('c')] } }, (id) => ratings.get(id))).toBeNull()
    expect(forecastProposal({ teamOne: { players: [guest('x')] }, teamTwo: { players: [roster('c')] } }, (id) => ratings.get(id))).toBeNull()
  })
})
