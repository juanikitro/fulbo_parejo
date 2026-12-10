import { describe, expect, it } from 'vitest'
import { adminHash, adminInterval, formatDate, metric, validAdminRange } from './metrics'

describe('admin presentation helpers', () => {
  it('recognizes only the historical admin home, never an auth or invitation hash', () => {
    expect(adminHash('#/admin')).toBe(true)
    expect(adminHash('#/admin/users')).toBe(false)
    expect(adminHash('#access_token=opaque')).toBe(false)
  })

  it('distinguishes zero from an absent or invalid metric and includes the percentage sign', () => {
    expect(metric(null)).toBe('—')
    expect(metric(NaN)).toBe('—')
    expect(metric(0)).toBe('0')
    expect(metric(42.25, '%')).toBe('42,3%')
  })

  it('keeps aggregate dates on their UTC calendar day', () => {
    expect(formatDate('2026-08-01')).toMatch(/^1\D/)
  })

  it('requires both custom dates in ascending order', () => {
    expect(validAdminRange('custom', '', '2026-09-01')).toBe(false)
    expect(validAdminRange('custom', '2026-09-01', '2026-08-01')).toBe(false)
    expect(validAdminRange('custom', '2026-08-01', '2026-09-01')).toBe(true)
    expect(validAdminRange('30d', '', '')).toBe(true)
  })

  it('uses the dashboard UTC period for bounded match filtering', () => {
    const clock = new Date('2026-08-01T23:50:00-03:00')
    expect(adminInterval('7d', '', '', clock)).toEqual({ from: '2026-07-27', to: '2026-08-03' })
    expect(adminInterval('all', '', '', clock)).toEqual({})
  })
})
