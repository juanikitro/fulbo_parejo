import { describe, expect, it } from 'vitest'
import { availableReplacementPlayers, buildSubstitutionDraft } from './historySubstitutions'

const players = [
  { id: 'a', name: 'A', active: true }, { id: 'b', name: 'B', active: true },
  { id: 'c', name: 'C', active: true }, { id: 'd', name: 'D', active: true },
  { id: 'e', name: 'E', active: true }, { id: 'x', name: 'X', active: false },
]
const slots = [
  { playerId: 'a', team: 1 as const, ordinal: 0, originalPlayerId: 'a' },
  { playerId: 'b', team: 2 as const, ordinal: 0, originalPlayerId: 'b' },
]

describe('historical participant substitutions', () => {
  it('offers active nonparticipants from the same roster, plus the explicitly unassigned player', () => {
    expect(availableReplacementPlayers(slots, players, 'e', new Map(), 'a')).toEqual(['c', 'd', 'e'])
  })

  it('excludes every original participant unless restoring that player to their own slot', () => {
    expect(availableReplacementPlayers([
      { playerId: 'c', team: 1, ordinal: 0, originalPlayerId: 'a' },
      { playerId: 'd', team: 2, ordinal: 0, originalPlayerId: 'b' },
    ], players, null, new Map(), 'c')).toEqual(['a', 'e'])
  })

  it('prevents the same incoming player from being selected across either team', () => {
    const drafts = new Map([['a', 'e']])
    expect(availableReplacementPlayers(slots, players, null, drafts, 'b')).toEqual(['c', 'd'])
  })

  it('allows restoring the edited slot and blocks the same incoming player on the other side', () => {
    const drafts = new Map([['a', 'e']])
    expect(availableReplacementPlayers(slots, players, null, drafts, 'a')).toContain('a')
    expect(availableReplacementPlayers(slots, players, null, drafts, 'b')).not.toContain('e')
  })

  it('replaces a slot without carrying the outgoing player rating or goals', () => {
    expect(buildSubstitutionDraft([{ playerId: 'a', team: 1, ordinal: 0 }, { playerId: 'b', team: 2, ordinal: 0 }], new Map([['a', 'c']]))).toEqual([
      { outgoingPlayerId: 'a', incomingPlayerId: 'c', team: 1, ordinal: 0 },
    ])
  })
})
