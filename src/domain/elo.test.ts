import { describe, expect, it } from 'vitest'
import { RATING_MIN, RATING_SCALE } from './elo'

describe('rating scale', () => {
  it('is the single 1-100 scale', () => {
    expect([RATING_MIN, RATING_SCALE]).toEqual([1, 100])
  })
})
