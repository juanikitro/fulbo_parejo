import { expect, it } from 'vitest'
import { parseInitialRating, requestedBaseRating } from './initialRating'

it('validates the stored base scale without treating an empty draft as zero', () => {
  expect(parseInitialRating('')).toBeNull()
  expect(parseInitialRating('101')).toBeNull()
  expect(parseInitialRating('-1')).toBeNull()
  expect(parseInitialRating('0')).toBe(0)
  expect(parseInitialRating('8.25')).toBe(8.25)
})

it('omits a stale form’s unchanged base from a metadata-only update', () => {
  expect(requestedBaseRating(6, 6)).toBeNull()
  expect(requestedBaseRating(8, 6)).toBe(8)
  expect(requestedBaseRating(0, 6)).toBe(0)
})
