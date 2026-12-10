import { describe, expect, it } from 'vitest'
import { decodePrivateProposal, projectPrivateProposal } from '../domain/matchProposalContract'

describe('private match proposal response', () => {
  it('returns assignments only and orders each team by opaque ID, not by rating', () => {
    const player = (id: string, rating: number) => ({
      id, name: id, baseRating: rating, learnedRating: rating, eloSeed: rating, icon: '⚽', color: '#fff',
    })
    const proposal = {
      teamOne: { name: 'Claro', operationalRating: 15, players: [player('C', 10), player('A', 5)] },
      teamTwo: { name: 'Oscuro', operationalRating: 14, players: [player('D', 9), player('B', 5)] },
      unassigned: player('E', 1),
      balanceGap: 1, goalkeeperCompensation: 0, positionPenalty: 0,
    }

    expect(projectPrivateProposal(proposal)).toEqual({
      teamOne: ['A', 'C'], teamTwo: ['B', 'D'], unassigned: 'E',
    })
  })

  it('accepts only a complete, disjoint partition of the requested lineup', () => {
    const selected = ['a', 'b', 'c']
    expect(decodePrivateProposal({ teamOne: ['b'], teamTwo: ['a'], unassigned: 'c' }, selected))
      .toEqual({ teamOne: ['b'], teamTwo: ['a'], unassigned: 'c' })
    expect(() => decodePrivateProposal({ teamOne: ['b'], teamTwo: ['b'], unassigned: 'c' }, selected)).toThrow()
    expect(() => decodePrivateProposal({ teamOne: ['a'], teamTwo: ['a'], unassigned: null }, ['a', 'a'])).toThrow()
    expect(() => decodePrivateProposal({ teamOne: ['b'], teamTwo: ['a'], unassigned: 'c', balanceGap: 0.02 }, selected)).toThrow()
  })
})
