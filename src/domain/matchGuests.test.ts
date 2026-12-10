import { describe, expect, it, vi } from 'vitest'
import { addMatchGuest, createGuestMatchProposal, canRecordMatchProposal } from './matchGuests'
import type { Player } from './types'
import '../views/MatchGuestEditor.test'

const ana: Player = { id: 'ana', name: 'Ana', baseRating: 9, learnedRating: 9, eloSeed: 9, icon: '⚽', color: '#fff' }
const guest = addMatchGuest([], '  Ana  ', () => 'opaque')[0]!

describe('temporary match guests', () => {
  it('keeps names independent from identity and does not attach a rating', () => {
    expect(guest).toEqual({ kind: 'guest', id: 'guest:opaque', name: 'Ana', icon: '👤', color: '#d9d4bf' })
    expect(addMatchGuest([guest], '   ', () => 'next')).toEqual([guest])
    expect(addMatchGuest([guest], 'Ana', () => 'next').map(({ id }) => id)).toEqual(['guest:opaque', 'guest:next'])
  })

  it('projects a mixed proposal by reference without exposing rating fields', () => {
    const matcher = vi.fn(() => ({ teamOne: { name: 'Claro', ids: [ana.id] }, teamTwo: { name: 'Oscuro', ids: [guest.id] } }))
    const result = createGuestMatchProposal([ana], [guest], matcher)
    expect(matcher).toHaveBeenCalledWith([ana], [guest])
    expect(result.teamOne.players).toEqual([{ kind: 'roster', id: 'ana', name: 'Ana', icon: '⚽', color: '#fff' }])
    expect(result.teamTwo.players).toEqual([guest])
  })

  it('rejects lost or duplicated players and blocks recording even for an unassigned guest', () => {
    const bruno = { ...ana, id: 'bruno', name: 'Bruno' }
    const teams = { teamOne: { name: 'Claro', ids: [ana.id] }, teamTwo: { name: 'Oscuro', ids: [bruno.id] } }
    expect(() => createGuestMatchProposal([ana, bruno], [guest], () => teams)).toThrow()
    expect(() => createGuestMatchProposal([ana, bruno], [guest], () => ({ ...teams, unassignedId: ana.id }))).toThrow()
    const mixed = createGuestMatchProposal([ana, bruno], [guest], () => ({ ...teams, unassignedId: guest.id }))
    expect(mixed.unassigned).toEqual(guest)
    expect(canRecordMatchProposal(mixed)).toBe(false)
    expect(canRecordMatchProposal({ teamOne: { name: 'Claro', players: [ana], operationalRating: 9 }, teamTwo: { name: 'Oscuro', players: [bruno], operationalRating: 9 }, balanceGap: 0, goalkeeperCompensation: 0, positionPenalty: 0 })).toBe(true)
  })
})
