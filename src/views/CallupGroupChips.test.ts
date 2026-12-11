import { describe, expect, it } from 'vitest'
import { callupColumns } from './CallupGroupChips'

describe('callupColumns', () => {
  it('keeps a line on one row when every chip fits', () => {
    expect(callupColumns([100, 100, 100], 316)).toBe(3)
  })

  it('splits into two balanced rows when the line overflows', () => {
    expect(callupColumns([100, 100, 100], 315)).toBe(2)
    expect(callupColumns(Array(13).fill(100), 600)).toBe(7)
  })

  it('handles empty and single-chip lines', () => {
    expect(callupColumns([], 300)).toBe(1)
    expect(callupColumns([400], 300)).toBe(1)
  })
})
