import { describe, expect, it, vi } from 'vitest'

const queries = vi.hoisted(() => {
  const maybeSingle = vi.fn()
  const limit = vi.fn(() => ({ maybeSingle }))
  const order = vi.fn(() => ({ limit }))
  const eq = vi.fn(() => ({ order }))
  const select = vi.fn(() => ({ eq }))
  const single = vi.fn()
  const returning = vi.fn(() => ({ single }))
  const ownerFilter = vi.fn(() => ({ select: returning }))
  const rosterFilter = vi.fn(() => ({ eq: ownerFilter }))
  const insert = vi.fn(() => ({ select: returning }))
  const update = vi.fn(() => ({ eq: rosterFilter }))
  const from = vi.fn((_relation: string) => ({ select, insert, update }))
  return { maybeSingle, limit, order, from, insert, update, rosterFilter, ownerFilter, returning, single }
})

vi.mock('./supabase', () => ({
  supabase: { from: queries.from },
}))

import { createRoster, findExistingRosterId, renameRoster } from './repository'

describe('findExistingRosterId', () => {
  it('devuelve null con cuenta sin planteles y no escribe un plantel por defecto', async () => {
    queries.maybeSingle.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: null, error: null })
    await expect(findExistingRosterId('cuenta-nueva')).resolves.toBeNull()
    expect(queries.insert).not.toHaveBeenCalled()
  })

  it('elige determinísticamente el primer plantel propio cuando la cuenta tiene varios', async () => {
    queries.maybeSingle.mockResolvedValueOnce({ data: { id: 'plantel-inicial' }, error: null })

    await expect(findExistingRosterId('cuenta-1')).resolves.toBe('plantel-inicial')

    expect(queries.order).toHaveBeenCalledWith('created_at', { ascending: true })
    expect(queries.limit).toHaveBeenCalledWith(1)
  })

  it('abre el plantel compartido de una cuenta sin plantel propio sin intentar crear uno', async () => {
    queries.from.mockClear()
    queries.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockImplementationOnce(async () => {
        const relation = queries.from.mock.lastCall?.[0]
        return relation === 'roster_access'
          ? { data: { roster_id: 'plantel-compartido' }, error: null }
          : { data: null, error: { code: '42501', message: 'permission denied' } }
      })

    await expect(findExistingRosterId('cuenta-colaboradora')).resolves.toBe('plantel-compartido')

    expect(queries.from.mock.calls).toEqual([['rosters'], ['roster_access']])
  })
})

describe('roster writes', () => {
  it('rejects invalid names before making a network request', async () => {
    queries.from.mockClear()
    await expect(createRoster('owner', ' x ')).rejects.toThrow('entre 2 y 40')
    await expect(renameRoster('roster', 'owner', 'x'.repeat(41))).rejects.toThrow('entre 2 y 40')
    expect(queries.from).not.toHaveBeenCalled()
  })

  it('creates a named roster with the signed-in owner and returns the confirmed row', async () => {
    queries.single.mockResolvedValueOnce({ data: { id: 'new', name: 'Fútbol', owner_id: 'owner' }, error: null })
    await expect(createRoster('owner', ' Fútbol ')).resolves.toEqual({ id: 'new', name: 'Fútbol', ownerId: 'owner' })
    expect(queries.insert).toHaveBeenCalledWith({ owner_id: 'owner', name: 'Fútbol' })
    expect(queries.returning).toHaveBeenCalledWith('id,name,owner_id')
  })

  it('requests a name-only change on the selected roster owner and fails without an updated row', async () => {
    queries.single.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    await expect(renameRoster('roster', 'owner', ' Nuevo ')).rejects.toThrow('No se pudo renombrar')
    expect(queries.update).toHaveBeenCalledWith({ name: 'Nuevo' })
    expect(queries.rosterFilter).toHaveBeenCalledWith('id', 'roster')
    expect(queries.ownerFilter).toHaveBeenCalledWith('owner_id', 'owner')
  })
})
