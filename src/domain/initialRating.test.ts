import { describe, expect, it } from 'vitest'
import { assessmentSd, certaintyLabel, certaintyLevel, defaultPriorSd, parseInitialRating, priorFromAnchors, priorFromNumber, priorFromVotes, requestedBaseRating, resolvePrior } from './initialRating'

it('validates the 1-100 scale without treating an empty draft as zero', () => {
  expect(parseInitialRating('')).toBeNull()
  expect(parseInitialRating('101')).toBeNull()
  expect(parseInitialRating('-1')).toBeNull()
  expect(parseInitialRating('0')).toBeNull()
  expect(parseInitialRating('1')).toBe(1)
  expect(parseInitialRating('100')).toBe(100)
  expect(parseInitialRating('8.25')).toBe(8.25)
})

it('omits a stale form’s unchanged base from a metadata-only update', () => {
  expect(requestedBaseRating(6, 6)).toBeNull()
  expect(requestedBaseRating(8, 6)).toBe(8)
  expect(requestedBaseRating(0, 6)).toBe(0)
})

describe('priors', () => {
  it('turns a number and its confidence into a mean and uncertainty', () => {
    expect(priorFromNumber(60, 'low', 100)).toEqual({ mean: 60, sd: 15 })
    expect(priorFromNumber(60, 'medium', 100)).toEqual({ mean: 60, sd: 10 })
    expect(priorFromNumber(60, 'high', 100)).toEqual({ mean: 60, sd: 6 })
    expect(priorFromNumber(6, 'high', 10)).toEqual({ mean: 6, sd: 0.6 })
    expect(priorFromNumber(120, 'low', 100).mean).toBe(100)
  })

  it('anchors between two teammates with half the gap as uncertainty', () => {
    expect(priorFromAnchors({ above: 60, below: 75 }, 100)).toEqual({ mean: 67.5, sd: 7.5 })
    expect(priorFromAnchors({ above: 60, below: 60.5 }, 100)).toEqual({ mean: 60.25, sd: 3 })
  })

  it('anchors against one side only with a wider uncertainty', () => {
    expect(priorFromAnchors({ above: 60 }, 100)).toEqual({ mean: 65, sd: 8 })
    expect(priorFromAnchors({ below: 60 }, 100)).toEqual({ mean: 55, sd: 8 })
    expect(priorFromAnchors({}, 100)).toBeNull()
  })

  it('rejects inconsistent anchors', () => {
    expect(priorFromAnchors({ above: 70, below: 60 }, 100)).toBeNull()
  })

  it('shrinks votes toward the roster mean and narrows with agreement', () => {
    const single = priorFromVotes([80], 50, 100)
    expect(single.mean).toBe(65)
    expect(single.sd).toBeCloseTo(Math.sqrt(100 ** 2 * 0.01 + 16), 1)
    const agreeing = priorFromVotes([70, 70, 70, 70], 50, 100)
    expect(agreeing.mean).toBe(66)
    expect(agreeing.sd).toBe(4)
    const split = priorFromVotes([40, 80], 50, 100)
    expect(split.sd).toBeGreaterThan(agreeing.sd)
    expect(split.sd).toBeLessThanOrEqual(15)
  })

  it('labels certainty and exposes the default constants', () => {
    expect(certaintyLabel(10, 100)).toBe('Recién llegado')
    expect(certaintyLabel(6, 100)).toBe('Ajustando')
    expect(certaintyLabel(4, 100)).toBe('Confiable')
    expect(defaultPriorSd(100)).toBe(10)
    expect(assessmentSd(10)).toBe(0.5)
  })

  it('resolves the prior for each mode', () => {
    const base = { value: 55, confidence: 'medium' as const, votes: [] }
    expect(resolvePrior({ ...base, mode: 'number' }, 50, 100)).toEqual({ mean: 55, sd: 10 })
    expect(resolvePrior({ ...base, mode: 'number', value: null }, 50, 100)).toBeNull()
    expect(resolvePrior({ ...base, mode: 'compare', above: 40, below: 60 }, 50, 100)).toEqual({ mean: 50, sd: 10 })
    expect(resolvePrior({ ...base, mode: 'compare' }, 50, 100)).toEqual({ mean: 50, sd: 10 })
    expect(resolvePrior({ ...base, mode: 'compare', above: 70, below: 60 }, 50, 100)).toBeNull()
    expect(resolvePrior({ ...base, mode: 'votes', votes: [70] }, 50, 100)?.mean).toBe(60)
  })
})

describe('certaintyLevel', () => {
  it('maps the certainty label to a level', () => {
    expect(certaintyLevel(10, 100)).toBe('low')
    expect(certaintyLevel(6, 100)).toBe('mid')
    expect(certaintyLevel(2, 100)).toBe('high')
  })
})
