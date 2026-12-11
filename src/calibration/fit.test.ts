import { describe, expect, it } from 'vitest'
import { GRIDS, fit, withinOneStep } from './fit.ts'
import type { Grid } from './fit.ts'
import { generateRoster } from './synthetic.ts'

// Small grid keeps the test fast; every axis still contains the true value and its neighbours.
const grid: Grid = {
  sigma0: [10],
  goalsPerPoint: [0.1, 0.15, 0.2, 0.25, 0.3],
  marginNoise: [2, 2.5, 3, 3.5, 4],
  drift: [1],
  assessNoise: [5],
}

describe('grid fit', () => {
  it('recovers the true goals per point and margin noise within one grid step', () => {
    const rosters = [1, 2, 3].map((seed) =>
      generateRoster({ seed, players: 24, matches: 300, kTrue: 0.2, noiseTrue: 3, driftTrue: 1, nullMarginRate: 0, balanceNoise: 40 }),
    )
    const report = fit(rosters.map((r) => r.data), { grid })
    expect(withinOneStep(grid.goalsPerPoint, report.best.constants.goalsPerPoint, 0.2)).toBe(true)
    expect(withinOneStep(grid.marginNoise, report.best.constants.marginNoise, 3)).toBe(true)
    expect(report.deltaLogLik).toBeGreaterThanOrEqual(0)
  })

  it('reports assessment noise as not fittable without assessments, and fits it with them', () => {
    const none = fit(generateRoster({ seed: 1, matches: 30 }).data, { grid: { ...grid, goalsPerPoint: [0.15], marginNoise: [2.5] } })
    expect(none.assessNoise.status).toBe('not-fittable')
    const some = fit(generateRoster({ seed: 1, matches: 60, assessments: 15 }).data, {
      grid: { ...grid, goalsPerPoint: [0.15], marginNoise: [2.5], assessNoise: [2.5, 5, 10] },
    })
    expect(some.assessNoise.status).toBe('fitted')
  })

  it('ships grids that contain the default constants', () => {
    for (const g of Object.values(GRIDS)) {
      expect(g.sigma0).toContain(10)
      expect(g.goalsPerPoint).toContain(0.15)
      expect(g.marginNoise).toContain(2.5)
      expect(g.drift).toContain(1)
      expect(g.assessNoise).toContain(5)
    }
  })
})
