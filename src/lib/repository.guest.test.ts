import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DemoStorage } from './demoRepository'

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: { from, rpc } }))

import { createGuestRepository, GUEST_ROSTER_ID } from './guestMode'
import { createRosterInvitation, getRosterRole, importGuestRoster, loadPlayers, recordMatch, setGuestRepository, usingGuestRepository } from './repository'

const memoryStorage = (): DemoStorage => {
  const values = new Map<string, string>()
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: (key) => { values.delete(key) } }
}

afterEach(() => { setGuestRepository(null); from.mockReset(); rpc.mockReset() })

describe('repository backend selection with Supabase configured', () => {
  it('routes every call to the guest roster in guest mode without reaching Supabase', async () => {
    const guest = createGuestRepository(memoryStorage())
    await guest.createPlayer(GUEST_ROSTER_ID, { name: 'Ana', baseRating: 50, learnedRating: 50, eloSeed: 50, icon: '⚽', color: '#000000' })
    setGuestRepository(guest)

    expect(usingGuestRepository()).toBe(true)
    expect(await getRosterRole(GUEST_ROSTER_ID)).toBe('owner')
    expect(await loadPlayers(GUEST_ROSTER_ID)).toEqual([expect.objectContaining({ name: 'Ana' })])
    await expect(recordMatch(GUEST_ROSTER_ID, { name: 'A', players: [], operationalRating: 0 }, { name: 'B', players: [], operationalRating: 0 }, undefined, 'draw')).rejects.toThrow('Entrá con Google')
    await expect(createRosterInvitation(GUEST_ROSTER_ID)).rejects.toThrow('Entrá con Google')
    expect(from).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('goes back to Supabase as soon as guest mode is switched off', async () => {
    setGuestRepository(createGuestRepository(memoryStorage()))
    setGuestRepository(null)
    rpc.mockResolvedValueOnce({ data: 'owner', error: null })

    expect(usingGuestRepository()).toBe(false)
    expect(await getRosterRole('r1')).toBe('owner')
    expect(rpc).toHaveBeenCalledWith('get_roster_role', { p_roster_id: 'r1' })
  })
})

describe('importGuestRoster', () => {
  const journal = { version: 1 as const, userId: 'u1', rosterId: 'r-new', rosterName: 'Mi plantel', players: [{ localId: 'a', remoteId: 'p1' }, { localId: 'b', remoteId: 'p2' }] }
  const row = (id: string) => ({ id, name: id, base_rating: 50, learned_rating: 50, elo_seed: 50, prior_sd: 10, rating_sd: 10, preferred_position: null, secondary_position: null, icon: '⚽', color: '#000000', archived_at: null })
  const tables = (found: { roster?: unknown; players?: unknown[] }) => {
    const upsert = vi.fn().mockResolvedValue({ error: null })
    const rosterCheck = { eq: () => ({ maybeSingle: async () => ({ data: found.roster ?? null, error: null }) }) }
    const playerCheck = { eq: () => ({ in: async () => ({ data: found.players ?? [], error: null }) }) }
    from.mockImplementation((table: string) => ({ upsert, select: () => table === 'rosters' ? rosterCheck : playerCheck }))
    return upsert
  }

  it('writes the roster and all players with client ids, ignoring rows that already exist', async () => {
    const upsert = tables({ roster: { id: 'r-new', owner_id: 'u1' }, players: [{ id: 'p1' }, { id: 'p2' }] })
    await importGuestRoster('u1', journal, [row('p1'), row('p2')])
    expect(from.mock.calls.map(([table]) => table)).toEqual(['rosters', 'players', 'rosters', 'players'])
    expect(upsert).toHaveBeenNthCalledWith(1, { id: 'r-new', owner_id: 'u1', name: 'Mi plantel' }, { onConflict: 'id', ignoreDuplicates: true })
    expect(upsert).toHaveBeenNthCalledWith(2, [{ ...row('p1'), roster_id: 'r-new' }, { ...row('p2'), roster_id: 'r-new' }], { onConflict: 'id', ignoreDuplicates: true })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('fails instead of reporting success when the server did not keep every player', async () => {
    tables({ roster: { id: 'r-new', owner_id: 'u1' }, players: [{ id: 'p1' }] })
    await expect(importGuestRoster('u1', journal, [row('p1'), row('p2')])).rejects.toThrow('No se pudo guardar')
  })

  it('fails when the roster id belongs to nobody visible to this account', async () => {
    tables({ roster: null })
    await expect(importGuestRoster('u1', journal, [row('p1')])).rejects.toThrow('No se pudo guardar')
  })

  it('never runs while guest mode is still on', async () => {
    setGuestRepository(createGuestRepository(memoryStorage()))
    await expect(importGuestRoster('u1', journal, [])).rejects.toThrow()
    expect(from).not.toHaveBeenCalled()
  })
})
