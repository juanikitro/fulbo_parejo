import { expect, it } from 'vitest'
import { addMatchGuest, canRecordMatchProposal, createGuestMatchProposal } from './matchGuests'
import { planGuestMatch, projectDraftShare } from './matchFlow'
import { createMatchProposal } from './matchmaking'
import type { Player } from './types'

const rosterPlayer = (id: string, rating: number, preferredPosition?: Player['preferredPosition']): Player => ({
  id, name: id, baseRating: rating, learnedRating: rating, eloSeed: rating, preferredPosition, icon: '⚽', color: '#000',
})
const guest = addMatchGuest([], 'Visitante', () => 'opaque')[0]!

it('uses roster-scale neutral weight and projects only participant identities', () => {
  const players = [rosterPlayer('Ana', 65), rosterPlayer('Beto', 85)]
  const proposal = createGuestMatchProposal(players, [guest], (roster, guests) => planGuestMatch(roster, guests, new Map()))
  expect(proposal.teamOne.name).toBe('Equipo Claro')
  expect(proposal.teamTwo.name).toBe('Equipo Oscuro')
  expect([...proposal.teamOne.players, ...proposal.teamTwo.players]).toContainEqual(guest)
  expect(proposal.unassigned?.kind).toBe('roster')
  expect(JSON.stringify(proposal)).not.toMatch(/rating|neutralWeight|balanceGap|strength|offset/i)
  expect(canRecordMatchProposal(proposal)).toBe(false)
})

it('never records a mixed proposal even if the actual matcher leaves its guest unassigned', () => {
  const players = [rosterPlayer('Ana', 80, 'PO'), rosterPlayer('Beto', 80, 'PO')]
  const proposal = createGuestMatchProposal(players, [guest], (roster, guests) => planGuestMatch(roster, guests, new Map()))
  expect(proposal.unassigned).toEqual(guest)
  expect(canRecordMatchProposal(proposal)).toBe(false)
})

it('gives the draft PNG only identities even when the legacy matcher returns rated teams', () => {
  const proposal = createMatchProposal([rosterPlayer('Ana', 72, 'PO'), rosterPlayer('Beto', 85, 'PO')])
  const share = projectDraftShare(proposal)
  expect(share.teamOne).toEqual({
    name: 'Equipo Claro',
    players: [{ id: 'Beto', name: 'Beto', icon: '⚽', color: '#000', preferredPosition: 'PO' }],
  })
  expect(share.teamTwo.players.map(({ id }) => id)).toEqual(['Ana'])
  expect(JSON.stringify(share)).not.toMatch(/rating|balanceGap|strength|offset/i)
})

it('preserves both fixed sides, all three keepers, and one unassigned identity in an odd mixed call-up', () => {
  const roster = [rosterPlayer('Ana', 75, 'PO'), rosterPlayer('Beto', 73, 'PO'),
    rosterPlayer('Cami', 78, 'PO'), rosterPlayer('Dani', 62)]
  const locks = new Map([['Ana', 'teamTwo'], ['Cami', 'teamOne']] as const)
  const result = createGuestMatchProposal(roster, [guest], (players, guests) => planGuestMatch(players, guests, new Map(), locks))
  expect(result.teamOne.players.map(({ id }) => id)).toContain('Cami')
  expect(result.teamTwo.players.map(({ id }) => id)).toContain('Ana')
  expect([result.teamOne.players.length, result.teamTwo.players.length]).toEqual([2, 2])
  const identities = [...result.teamOne.players, ...result.teamTwo.players, result.unassigned!]
  expect(identities.map(({ id }) => id).sort()).toEqual(['Ana', 'Beto', 'Cami', 'Dani', guest.id].sort())
  expect(canRecordMatchProposal(result)).toBe(false)
})

it('rejects mixed over-capacity locks and never treats a guest as a fixable roster player', () => {
  const roster = [rosterPlayer('Ana', 75), rosterPlayer('Beto', 73)]
  expect(() => planGuestMatch(roster, [guest], new Map(), new Map([['Ana', 'teamOne'], ['Beto', 'teamOne']])))
    .toThrow(expect.objectContaining({ code: 'team-capacity' }))
  expect(() => planGuestMatch(roster, [guest], new Map(), new Map([[guest.id, 'teamTwo']])))
    .toThrow(expect.objectContaining({ code: 'player-unavailable' }))
})
