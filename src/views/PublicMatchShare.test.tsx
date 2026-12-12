import { describe, expect, it, vi } from 'vitest'
import type { PublicLineup, PublicReading } from '../domain/publicMatch'
import { createLinkWithFallback } from './PublicMatchShare'

const details = { venue: '', date: '', time: '' }
const lineup = { teams: [{ name: 'A', players: [] }, { name: 'B', players: [] }], unassigned: null } as unknown as PublicLineup
const created = { token: 't', expiresAt: 'x' }

describe('createLinkWithFallback', () => {
  it('sends the reading with its favourite', async () => {
    const create = vi.fn(async () => created)
    const reading: PublicReading = { verdict: 'picante', partnerships: [null, null], favourite: { team: 1, edge: 'claro' } }
    await expect(createLinkWithFallback(create, 'r1', details, lineup, reading)).resolves.toBe(created)
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith('r1', details, lineup, reading)
  })

  it('retries once without the favourite, for a server that predates it', async () => {
    const create = vi.fn().mockRejectedValueOnce(new Error('No se pudo crear el link.')).mockResolvedValueOnce(created)
    await expect(createLinkWithFallback(create, 'r1', details, lineup, { verdict: 'picante', partnerships: [null, null], favourite: null })).resolves.toBe(created)
    expect(create).toHaveBeenLastCalledWith('r1', details, lineup, { verdict: 'picante', partnerships: [null, null] })
  })

  it('does not retry a reading without favourite and surfaces the second failure', async () => {
    const plain = vi.fn(async () => { throw new Error('límite') })
    await expect(createLinkWithFallback(plain, 'r1', details, lineup, { verdict: 'parejo', partnerships: [null, null] })).rejects.toThrow('límite')
    expect(plain).toHaveBeenCalledTimes(1)
    const twice = vi.fn(async () => { throw new Error('permiso') })
    await expect(createLinkWithFallback(twice, 'r1', details, lineup, { verdict: 'parejo', partnerships: [null, null], favourite: null })).rejects.toThrow('permiso')
    expect(twice).toHaveBeenCalledTimes(2)
  })
})
