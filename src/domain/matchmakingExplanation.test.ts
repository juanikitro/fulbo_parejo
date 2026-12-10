import { expect, it } from 'vitest'
import { chemistryPairsFromHistory, chemistryScores, type ChemistryMatch } from './chemistry'
import { createMatchProposal } from './matchmaking'
import { describeMatchProposal } from './matchmakingExplanation'
import type { Player } from './types'

const players: Player[] = ['ana', 'bea', 'cami', 'dani'].map((id) => ({
  id, name: id, baseRating: 6, learnedRating: 6, eloSeed: 6, icon: '⚽', color: '#000000',
}))
const sharedWin: ChemistryMatch = { outcome: 'team_one', teams: [['ana', 'bea'], []] }
const proposalWithEvidence = (history: ChemistryMatch[]) => {
  const pairs = chemistryPairsFromHistory(history)
  return createMatchProposal(players, chemistryScores(pairs), chemistryScores(pairs, { sufficientEvidenceOnly: true }))
}

it('credits chemistry only when established pairs reproduce a different automatic split', () => {
  const withEvidence = describeMatchProposal(proposalWithEvidence([sharedWin, sharedWin, sharedWin, sharedWin]))
  expect(withEvidence.criteria.join(' ')).toContain('al menos 4 partidos')
  expect(describeMatchProposal(proposalWithEvidence([sharedWin])).criteria.join(' ')).not.toContain('química')
  const nonDecisive: ChemistryMatch = { outcome: 'team_one', teams: [['ana', 'cami'], []] }
  expect(describeMatchProposal(proposalWithEvidence(Array(4).fill(nonDecisive))).criteria.join(' ')).not.toContain('química')
})

it('does not carry automatic evidence over to changed sides or manual swaps', () => {
  const proposal = proposalWithEvidence(Array(4).fill(sharedWin))
  const [a, b] = proposal.teamOne.players
  const [c, d] = proposal.teamTwo.players
  const edited = {
    ...proposal,
    teamOne: { ...proposal.teamOne, players: [a, d] },
    teamTwo: { ...proposal.teamTwo, players: [c, b] },
  }
  for (const text of [describeMatchProposal(edited), describeMatchProposal(proposal, { manuallyAdjusted: true })]) {
    expect(text.summary).toContain('ajuste manual')
    expect(text.criteria.join(' ')).not.toContain('química')
  }
})

it('reports the unassigned player without claiming a globally optimal split', () => {
  const proposal = createMatchProposal(players.slice(0, 3))
  const { summary, criteria } = describeMatchProposal(proposal)
  expect(summary).toContain(`${proposal.unassigned?.name} sin asignar`)
  expect(criteria.join(' ')).toContain('convocatoria impar')
  expect(criteria.join(' ')).not.toContain('mejor')
})
