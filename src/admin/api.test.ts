import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('../lib/supabase', () => ({ supabase: { functions: { invoke } } }))

import { adminRequest, isAdmin } from './api'

describe('admin authorization client', () => {
  beforeEach(() => invoke.mockReset())

  it('uses the Railway function for access and requires the exact server role', async () => {
    invoke.mockResolvedValueOnce({ data: { isAdmin: true, role: 'superadmin' }, error: null })
    invoke.mockResolvedValueOnce({ data: { isAdmin: true, role: 'coach' }, error: null })
    await expect(isAdmin()).resolves.toBe(true)
    expect(invoke).toHaveBeenCalledWith('admin-metrics', { body: { action: 'access' } })
    await expect(isAdmin()).resolves.toBe(false)
  })

  it('classifies denials by HTTP status and does not expose the response body', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response('synthetic-private-data', { status: 403 }) } })
    await expect(adminRequest('summary')).rejects.toMatchObject({ kind: 'denied' })
    await expect(adminRequest('summary')).rejects.not.toThrow('synthetic-private-data')
  })

  it('sends only aggregate filter fields', async () => {
    invoke.mockResolvedValue({ data: { range: {} }, error: null })
    await adminRequest('summary', { preset: 'custom', from: '2026-08-01', to: '2026-09-01' })
    expect(invoke).toHaveBeenCalledWith('admin-metrics', { body: { action: 'summary', preset: 'custom', from: '2026-08-01', to: '2026-09-01' } })
  })
})
