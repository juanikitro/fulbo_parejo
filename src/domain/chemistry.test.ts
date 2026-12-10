import { describe, expect, it } from 'vitest'
import { chemistryExtremes, chemistryFromHistory, chemistryPairsFromHistory, chemistryScores, pairChemistry } from './chemistry'

it('restores shared counts and disjoint rankings without altering scoring or crediting thin evidence', () => {
  const pairs = chemistryPairsFromHistory([
    ...Array.from({ length: 4 }, () => ({ outcome: 'team_one' as const, teams: [['ana', 'bea'], []] as const })),
    { outcome: 'team_two', teams: [['ana', 'cami'], []] },
  ])
  expect(pairs).toEqual([
    { playerIds: ['ana', 'bea'], score: 1, matches: 4 },
    { playerIds: ['ana', 'cami'], score: -0.25, matches: 1 },
  ])
  expect(chemistryExtremes(pairs, 1)).toEqual({ strongest: [pairs[0]], weakest: [pairs[1]] })
  expect(pairChemistry(chemistryScores(pairs, { sufficientEvidenceOnly: true }), 'ana', 'cami')).toBe(0)
  expect(pairChemistry(chemistryScores(pairs, { sufficientEvidenceOnly: true }), 'ana', 'bea')).toBe(1)
})

describe('chemistryFromHistory', () => {
  it('rewards wins, gives draws a smaller reward, and penalizes losses for pairs on the same team', () => {
    const chemistry = chemistryFromHistory([
      { outcome: 'team_one', teams: [['ana', 'bea'], ['cami', 'dani']] },
      { outcome: 'draw', teams: [['ana', 'bea'], ['cami', 'dani']] },
      { outcome: 'team_two', teams: [['ana', 'bea'], ['cami', 'dani']] },
      { outcome: 'team_one', teams: [['ana', 'bea'], ['cami', 'dani']] },
    ])

    expect(pairChemistry(chemistry, 'ana', 'bea')).toBe(0.3125)
    expect(pairChemistry(chemistry, 'cami', 'dani')).toBe(-0.1875)
  })

  it('keeps early chemistry gradual until a pair has enough shared matches', () => {
    const chemistry = chemistryFromHistory([
      { outcome: 'team_one', teams: [['ana', 'bea'], ['cami', 'dani']] },
    ])

    expect(pairChemistry(chemistry, 'ana', 'bea')).toBe(0.25)
  })

  it('ignores players who only faced each other', () => {
    const chemistry = chemistryFromHistory([
      { outcome: 'team_one', teams: [['ana'], ['bea']] },
    ])

    expect(pairChemistry(chemistry, 'ana', 'bea')).toBe(0)
  })
})
