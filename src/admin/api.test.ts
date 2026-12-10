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

  it('uses only the safe directory actions and drops unrecognized request fields', async () => {
    invoke.mockResolvedValue({ data: { items: [] }, error: null })
    const options = { resource: 'matches' as const, page: 2, status: 'completed', inviteToken: 'synthetic-forbidden' }
    await adminRequest('directory', options)
    expect(invoke).toHaveBeenCalledWith('admin-metrics', { body: { action: 'directory', resource: 'matches', page: 2, status: 'completed' } })
    await adminRequest('directory-detail', { resource: 'matches', id: 'fixture', page: 1 })
    expect(invoke).toHaveBeenLastCalledWith('admin-metrics', { body: { action: 'directory-detail', resource: 'matches', id: 'fixture', page: 1 } })
  })

  it('classifies a missing protected detail without reading private error content', async () => {
    invoke.mockResolvedValue({ error: { context: new Response('synthetic-private-data', { status: 404 }) } })
    await expect(adminRequest('directory-detail', { resource: 'users', id: 'fixture', page: 1 })).rejects.toMatchObject({ kind: 'not_found' })
  })
})
