import { describe, expect, it, vi } from 'vitest'
import { createPublicMatchApi, decodePublicMatch } from './publicMatchApi'
import type { PublicLineup, PublicReading } from '../domain/publicMatch'

vi.mock('./supabase', () => ({ supabase: null }))

const player = (name: string) => ({ name, icon: '⚽', color: '#ff8800', position: null, secondary: false, guest: false })
const lineup: PublicLineup = { teams: [{ name: 'Equipo Claro', players: [player('Ana')] }, { name: 'Equipo Oscuro', players: [player('Beto')] }], unassigned: null }
const reading: PublicReading = { verdict: 'parejo', partnerships: [null, null] }
const details = { venue: ' El Globito ', date: '2026-12-17', time: '21:00' }
const token = '0123456789abcdef0123456789abcdef'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

describe('publicMatchApi with Supabase', () => {
  it('creates through the RPC with trimmed optional details and returns the token', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ token, expires_at: '2026-12-25T00:00:00Z' }], error: null })
    const api = createPublicMatchApi({ rpc }, null)
    await expect(api.create('r1', details, lineup, reading)).resolves.toEqual({ token, expiresAt: '2026-12-25T00:00:00Z' })
    expect(rpc).toHaveBeenCalledWith('create_public_match', {
      p_roster_id: 'r1', p_venue: 'El Globito', p_kickoff_date: '2026-12-17', p_kickoff_time: '21:00', p_lineup: lineup, p_reading: reading,
    })
    await api.create('r1', { venue: ' ', date: '', time: '' }, lineup, reading)
    expect(rpc).toHaveBeenLastCalledWith('create_public_match', expect.objectContaining({ p_venue: null, p_kickoff_date: null, p_kickoff_time: null }))
  })

  it('maps denial, rate limit and validation errors to Spanish messages', async () => {
    const failing = (code: string) => createPublicMatchApi({ rpc: vi.fn().mockResolvedValue({ data: null, error: { code } }) }, null)
    await expect(failing('42501').create('r1', details, lineup, reading)).rejects.toThrow('Sólo el Propietario y el Cuerpo técnico')
    await expect(failing('54000').create('r1', details, lineup, reading)).rejects.toThrow('límite de links')
    await expect(failing('XX000').create('r1', details, lineup, reading)).rejects.toThrow('No se pudo crear el link')
  })

  it('reads by token, treats null as unavailable and rejects malformed payloads', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: { venue: 'El Globito', kickoffDate: '2026-12-17', kickoffTime: '21:00', lineup, reading, expiresAt: 'x' }, error: null })
      .mockResolvedValueOnce({ data: null, error: null })
    const api = createPublicMatchApi({ rpc }, null)
    expect((await api.load(token))?.venue).toBe('El Globito')
    expect(rpc).toHaveBeenCalledWith('get_public_match', { p_token: token })
    expect(await api.load(token)).toBeNull()
  })

  it('revokes through the RPC', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null })
    await expect(createPublicMatchApi({ rpc }, null).revoke(token)).resolves.toBe(true)
    expect(rpc).toHaveBeenCalledWith('revoke_public_match', { p_token: token })
  })
})

describe('publicMatchApi in demo mode', () => {
  it('stores the link in the browser, reads it back and hides it once revoked', async () => {
    const api = createPublicMatchApi(null, memory())
    const { token: created } = await api.create('demo-roster', details, lineup, reading)
    expect(created).toMatch(/^[0-9a-f]{32}$/)
    expect(await api.load(created)).toMatchObject({ venue: 'El Globito', kickoffTime: '21:00', lineup, reading })
    expect(await api.revoke(created)).toBe(true)
    expect(await api.load(created)).toBeNull()
  })
})

describe('decodePublicMatch', () => {
  const valid = { venue: null, kickoffDate: null, kickoffTime: null, lineup, reading, expiresAt: '' }
  it('accepts the projection and rejects unknown verdicts, bad colours or a missing team', () => {
    expect(decodePublicMatch(valid)).toEqual(valid)
    expect(decodePublicMatch({ ...valid, reading: { ...reading, verdict: 'ganamos' } })).toBeNull()
    expect(decodePublicMatch({ ...valid, lineup: { ...lineup, teams: [lineup.teams[0]] } })).toBeNull()
    expect(decodePublicMatch({ ...valid, lineup: { ...lineup, teams: [{ name: 'A', players: [{ ...player('X'), color: 'red' }] }, lineup.teams[1]] } })).toBeNull()
    expect(decodePublicMatch('nope')).toBeNull()
  })

  it('keeps a closed favourite and rejects anything else in it', () => {
    const favourite = { team: 1, edge: 'claro' }
    expect(decodePublicMatch({ ...valid, reading: { ...reading, favourite } })?.reading.favourite).toEqual(favourite)
    expect(decodePublicMatch({ ...valid, reading: { ...reading, favourite: null } })?.reading.favourite).toBeNull()
    for (const bad of [{ team: 2, edge: 'claro' }, { team: 0, edge: 'paliza' }, { team: 0, edge: 'leve', margin: 1.3 }, 'Oscuro', 1]) {
      expect(decodePublicMatch({ ...valid, reading: { ...reading, favourite: bad } })).toBeNull()
    }
  })
})
