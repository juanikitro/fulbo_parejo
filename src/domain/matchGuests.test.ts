import { describe, expect, it, vi } from 'vitest'
import { addMatchGuest, createGuestMatchProposal, canRecordMatchProposal, toGuestMatchPayload, type GuestMatchProposal } from './matchGuests'
import type { Player } from './types'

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

describe('toGuestMatchPayload', () => {
  const roster = (id: string) => ({ kind: 'roster' as const, id, name: id, icon: '⚽', color: '#000' })
  const guest = (id: string, name: string) => ({ kind: 'guest' as const, id: `guest:${id}` as const, name, icon: '👤', color: '#d9d4bf' })
  const proposal = (unassigned?: GuestMatchProposal['unassigned']): GuestMatchProposal => ({
    kind: 'guest-match',
    teamOne: { name: 'Claro', players: [roster('a'), guest('g1', 'Luz')] },
    teamTwo: { name: 'Oscuro', players: [guest('g2', 'Beto'), roster('b')] },
    unassigned,
  })

  it('splits roster ids from guests, keeps team order and never leaks guest ids', () => {
    const payload = toGuestMatchPayload(proposal(roster('c')), new Map([['guest:g1', 2], ['guest:g2', null]]))
    expect(payload).toEqual({
      teamOne: ['a'], teamTwo: ['b'], unassignedPlayerId: 'c', rosterIds: ['a', 'b', 'c'],
      guests: [{ name: 'Luz', team: 1, goals: 2 }, { name: 'Beto', team: 2, goals: null }],
    })
    expect(JSON.stringify(payload)).not.toContain('guest:')
  })

  it('omits goals when undefined, keeps 0, and sends an unassigned guest as team null without goals', () => {
    const payload = toGuestMatchPayload(proposal(guest('g3', 'Ana')), new Map([['guest:g1', 0], ['guest:g3', 4]]))
    expect(payload.unassignedPlayerId).toBeNull()
    expect(payload.rosterIds).toEqual(['a', 'b'])
    expect(payload.guests).toEqual([{ name: 'Luz', team: 1, goals: 0 }, { name: 'Beto', team: 2 }, { name: 'Ana', team: null }])
  })
})
