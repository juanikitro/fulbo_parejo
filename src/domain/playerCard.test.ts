import { describe, expect, it } from 'vitest'
import { chemistryPairsFromHistory } from './chemistry'
import { bestPartner, buildPlayerCard, currentStreak, formatStreak, normalizedEvolution, ratingBand, ratingBandFrom } from './playerCard'

const entry = (id: string, day: number, result: 'win' | 'loss' | 'draw', ratingAfter: number | null = null) =>
  ({ id, createdAt: `2026-11-${String(day).padStart(2, '0')}T21:00:00Z`, result, ratingAfter })

describe('ratingBand', () => {
  it('shows a range and a name, never the number', () => {
    expect(ratingBand(73.42)).toEqual({ label: 'Crack', range: '70–79', tier: 4 })
    expect(ratingBand(39.99)).toMatchObject({ label: 'Potrero', range: '1–39' })
    expect(ratingBand(40)).toMatchObject({ label: 'Picado', range: '40–49' })
    expect(ratingBand(100)).toMatchObject({ label: 'Leyenda', range: '90–100' })
  })

  it('clamps posterior means outside 1-100', () => {
    expect(ratingBand(-4).label).toBe('Potrero')
    expect(ratingBand(112).label).toBe('Leyenda')
  })
})

describe('currentStreak', () => {
  it('counts the latest run of equal results, whatever the input order', () => {
    expect(currentStreak([entry('c', 3, 'win'), entry('a', 1, 'loss'), entry('b', 2, 'win')])).toEqual({ result: 'win', count: 2 })
    expect(currentStreak([])).toBeNull()
  })

  it('formats the streak in Spanish with singular and plural', () => {
    expect(formatStreak({ result: 'win', count: 3 })).toBe('3 victorias seguidas')
    expect(formatStreak({ result: 'draw', count: 1 })).toBe('1 empate')
    expect(formatStreak({ result: 'loss', count: 2 })).toBe('2 derrotas seguidas')
    expect(formatStreak(null)).toBe('Sin partidos')
  })
})

describe('bestPartner', () => {
  it('picks the teammate with the best chemistry among pairs with two shared matches', () => {
    const matches = [
      { outcome: 'team_one' as const, teams: [['me', 'ana', 'beto'], ['caro']] as const },
      { outcome: 'team_one' as const, teams: [['me', 'ana'], ['beto']] as const },
      { outcome: 'team_two' as const, teams: [['me', 'beto'], ['ana']] as const },
      { outcome: 'team_one' as const, teams: [['me', 'caro'], ['ana']] as const },
    ]
    expect(bestPartner('me', chemistryPairsFromHistory(matches))).toMatchObject({ playerId: 'ana', matches: 2 })
  })

  it('returns null without a pair that shared two matches', () => {
    expect(bestPartner('me', chemistryPairsFromHistory([{ outcome: 'team_one', teams: [['me', 'ana'], ['beto']] }]))).toBeNull()
  })
})

describe('buildPlayerCard', () => {
  it('assembles band, record, streak, partner name and the evolution in order', () => {
    const card = buildPlayerCard({
      player: { id: 'me', name: 'Ana', icon: 'A', color: '#f00', preferredPosition: 'MC', learnedRating: 66.4 },
      rosterName: 'Los del jueves',
      history: [entry('m2', 2, 'win', 64), entry('m1', 1, 'draw', 61.5), entry('m3', 3, 'win', 66.4)],
      chemistry: chemistryPairsFromHistory([
        { outcome: 'team_one', teams: [['me', 'beto'], ['caro']] },
        { outcome: 'team_one', teams: [['me', 'beto'], ['caro']] },
      ]),
      names: new Map([['beto', 'Beto']]),
    })
    expect(card).toMatchObject({
      name: 'Ana', rosterName: 'Los del jueves', position: 'MC', band: { label: 'Figura', range: '60–69' },
      record: { win: 2, draw: 1, loss: 0 }, streak: { result: 'win', count: 2 }, partner: { name: 'Beto', matches: 2 },
      evolution: [61.5, 64, 66.4],
    })
  })
})

describe('band floor and normalized evolution (what a linked player receives)', () => {
  it('keeps only the lower bound of the band', () => {
    expect([12, 39.9, 40, 66.4, 79.99, 95, 100].map(ratingBandFrom)).toEqual([1, 1, 40, 60, 70, 90, 90])
    expect(ratingBand(ratingBandFrom(66.4))).toEqual(ratingBand(66.4))
  })

  it('rescales the evolution to 0-100 between its own min and max', () => {
    expect(normalizedEvolution([61.5, 64, 66.5])).toEqual([0, 50, 100])
    expect(normalizedEvolution([64, 64])).toEqual([50, 50])
    expect(normalizedEvolution([])).toEqual([])
  })
})
