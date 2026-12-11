import { describe, expect, it } from 'vitest'
import { parseExport } from './exportFormat.ts'

const A = 'a0000000-0000-4000-8000-000000000001'
const B = 'a0000000-0000-4000-8000-000000000002'

const valid = () => ({
  scale: 100,
  players: [
    { id: A, seed: 50, priorSd: null, base: 50 },
    { id: B, seed: 55, priorSd: 8, base: 55 },
  ],
  timeline: [
    { kind: 'reset', order: 3, playerId: A },
    {
      kind: 'match',
      order: 1,
      teamOne: [{ id: A, performance: null }],
      teamTwo: [{ id: B, performance: 1 }],
      outcome: 'team_one',
      goalDifference: null,
    },
    { kind: 'assessment', order: 2, playerId: B, rating: 60 },
  ],
})

describe('parseExport', () => {
  it('normalises nulls and sorts the timeline by order', () => {
    const parsed = parseExport(valid())
    expect(parsed.timeline.map((e) => e.order)).toEqual([1, 2, 3])
    const match = parsed.timeline[0]
    expect(match.kind === 'match' && match.teamOne[0].performance).toBe(0)
    expect(parsed.players[0].priorSd).toBeNull()
  })

  it.each([
    ['a non-object root', () => 'nope', /\$: expected an object/],
    ['a missing scale', () => ({ ...valid(), scale: undefined }), /\$\.scale: expected a finite number/],
    ['no players', () => ({ ...valid(), players: [] }), /\$\.players: at least one player/],
    ['a duplicate player', () => ({ ...valid(), players: [valid().players[0], valid().players[0]] }), /duplicate player/],
    ['a non-positive priorSd', () => ({ ...valid(), players: [{ id: A, seed: 1, priorSd: 0, base: 1 }] }), /priorSd: expected a positive number/],
    ['an unknown event kind', () => ({ ...valid(), timeline: [{ kind: 'trade', order: 1 }] }), /timeline\[0\]\.kind: expected match, assessment, base or reset/],
    ['an unknown player in a reset', () => ({ ...valid(), timeline: [{ kind: 'reset', order: 1, playerId: 'zzz' }] }), /unknown player zzz/],
    ['a bad outcome', () => ({ ...valid(), timeline: [{ ...valid().timeline[1], outcome: 'win' }] }), /outcome: expected team_one, team_two or draw/],
    ['an out-of-range performance', () => ({ ...valid(), timeline: [{ ...valid().timeline[1], teamOne: [{ id: A, performance: 3 }] }] }), /performance: expected a value between -2 and 2/],
    ['an empty team', () => ({ ...valid(), timeline: [{ ...valid().timeline[1], teamTwo: [] }] }), /teamTwo: a team needs at least one player/],
    ['a player on both teams', () => ({ ...valid(), timeline: [{ ...valid().timeline[1], teamTwo: [{ id: A, performance: 0 }] }] }), /appears twice/],
    ['a negative goal difference', () => ({ ...valid(), timeline: [{ ...valid().timeline[1], goalDifference: -1 }] }), /goalDifference: expected a non-negative/],
    ['a non-numeric assessment', () => ({ ...valid(), timeline: [{ kind: 'assessment', order: 1, playerId: A, rating: '60' }] }), /rating: expected a finite number/],
  ])('rejects %s with a clear message', (_name, make, message) => {
    expect(() => parseExport(make())).toThrow(message)
  })
})

describe('guests', () => {
  const withGuests = (value: unknown) => {
    const v = valid()
    return { ...v, timeline: [{ ...v.timeline[1], guestsTeamOne: value }] }
  }
  it('defaults to zero and accepts non-negative integers', () => {
    const plain = parseExport(valid()).timeline[0]
    expect(plain.kind === 'match' && [plain.guestsTeamOne, plain.guestsTeamTwo]).toEqual([0, 0])
    const guest = parseExport(withGuests(2)).timeline[0]
    expect(guest.kind === 'match' && guest.guestsTeamOne).toBe(2)
  })
  it.each([[-1], [1.5], ['1']])('rejects guests %s', (value) => {
    expect(() => parseExport(withGuests(value))).toThrow(/guestsTeamOne: expected/)
  })
})
