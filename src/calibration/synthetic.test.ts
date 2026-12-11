import { describe, expect, it } from 'vitest'
import { parseExport } from './exportFormat.ts'
import { createRng, generateRoster } from './synthetic.ts'

describe('synthetic generator', () => {
  it('is deterministic for a fixed seed and differs across seeds', () => {
    const a = generateRoster({ seed: 7, assessments: 3, withPerformance: true })
    const b = generateRoster({ seed: 7, assessments: 3, withPerformance: true })
    expect(b).toEqual(a)
    expect(generateRoster({ seed: 8 }).data).not.toEqual(generateRoster({ seed: 7 }).data)
  })

  it('emits data the export validator accepts, with balanced team sizes and some unknown margins', () => {
    const roster = generateRoster({ seed: 3, matches: 120, nullMarginRate: 0.3 })
    const parsed = parseExport(JSON.parse(JSON.stringify(roster.data)))
    const matches = parsed.timeline.flatMap((e) => (e.kind === 'match' ? [e] : []))
    expect(matches).toHaveLength(120)
    expect(matches.every((m) => m.teamOne.length === m.teamTwo.length && [5, 7].includes(m.teamOne.length))).toBe(true)
    expect(matches.some((m) => m.outcome !== 'draw' && m.goalDifference === null)).toBe(true)
    expect(Object.keys(roster.trueSkills)).toHaveLength(24)
  })

  it('produces roughly standard normal draws', () => {
    const rng = createRng(1)
    const xs = Array.from({ length: 20000 }, () => rng.normal())
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)
    expect(Math.abs(mean)).toBeLessThan(0.03)
    expect(Math.abs(sd - 1)).toBeLessThan(0.03)
  })
})
