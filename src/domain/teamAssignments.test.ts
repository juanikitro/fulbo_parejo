import { expect, it } from 'vitest'
import { swapDraftPlayers } from './teamAssignments'
import type { MatchProposal, Player } from './types'

const player = (id: string, rating: number): Player => ({
  id, name: id, baseRating: rating, learnedRating: rating, eloSeed: rating, icon: '⚽', color: '#000',
})

it('rejects a manual swap with either fixed player without changing the proposal', () => {
  const a = player('a', 7)
  const b = player('b', 8)
  const proposal: MatchProposal = {
    teamOne: { name: 'Equipo Claro', players: [a], operationalRating: 7 },
    teamTwo: { name: 'Equipo Oscuro', players: [b], operationalRating: 8 },
    balanceGap: 1, positionPenalty: 0, goalkeeperCompensation: 0.4,
  }

  expect(swapDraftPlayers(proposal, 'a', 'b', new Map([['a', 'teamOne']]))).toBeNull()
  expect(swapDraftPlayers(proposal, 'a', 'b', new Map([['b', 'teamTwo']]))).toBeNull()
  expect(proposal.teamOne.players).toEqual([a])
  expect(proposal.teamTwo.players).toEqual([b])
  expect(swapDraftPlayers(proposal, 'a', 'b')).toEqual({
    ...proposal,
    teamOne: { ...proposal.teamOne, players: [b], operationalRating: 8 },
    teamTwo: { ...proposal.teamTwo, players: [a], operationalRating: 7 },
  })
})
