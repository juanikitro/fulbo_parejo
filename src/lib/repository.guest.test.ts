import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DemoStorage } from './demoRepository'

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: { from, rpc } }))

import { createGuestRepository, GUEST_ROSTER_ID } from './guestMode'
import { createRosterInvitation, getRosterRole, loadPlayers, recordMatch, setGuestRepository, usingGuestRepository } from './repository'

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
