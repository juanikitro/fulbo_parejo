import { describe, expect, it } from 'vitest'
import { chemistryFromHistory } from './chemistry'
import { createMatchProposal, createParticipantProposal, findComparableSwap, type MatchParticipant } from './matchmaking'
import type { TeamAssignments } from './teamAssignments'
import type { Player } from './types'

const makePlayer = (id: string, rating: number, position?: Player['preferredPosition']): Player => ({
  id,
  name: id,
  baseRating: rating,
  learnedRating: rating,
  eloSeed: rating,
  preferredPosition: position,
  icon: '⚽',
  color: '#000',
})

describe('createMatchProposal', () => {
  it('reports the keeperless-team compensation as a percentage of the call-up median', () => {
    const proposal = createMatchProposal([makePlayer('a', 40), makePlayer('b', 50), makePlayer('c', 60), makePlayer('d', 70)])
    expect(proposal.goalkeeperCompensation).toBeCloseTo(55 * 0.08)
  })

  it('uses a secondary goalkeeper for the other side when only one primary is available', () => {
    const reserve = { ...makePlayer('reserve', 9, 'DFC'), secondaryPosition: 'PO' as const }
    const proposal = createMatchProposal([reserve, makePlayer('first', 2, 'PO'), makePlayer('a', 5, 'DFC'), makePlayer('b', 6)])
    const reserveSide = [proposal.teamOne, proposal.teamTwo].find(({ players }) => players.includes(reserve))
    expect(reserveSide?.players.map(({ id }) => id)).not.toContain('first')
  })

  it('keeps two primary keepers separated instead of substituting two equally balanced backups', () => {
    const players = [makePlayer('first', 2, 'PO'), makePlayer('second', 10, 'PO'),
      { ...makePlayer('a', 3, 'DFC'), secondaryPosition: 'PO' as const },
      { ...makePlayer('b', 9, 'DFC'), secondaryPosition: 'PO' as const }]
    const proposal = createMatchProposal(players)
    expect([proposal.teamOne, proposal.teamTwo].map(({ players }) => players.filter(({ preferredPosition }) => preferredPosition === 'PO').length)).toEqual([1, 1])
  })

  it('moves a player to the secondary position only when it evens the lines', () => {
    const proposal = createMatchProposal([
      { ...makePlayer('a', 7, 'MC'), secondaryPosition: 'DFC' as const },
      makePlayer('b', 7, 'DFC'),
    ])
    expect(proposal.positionPenalty).toBeCloseTo(0.05)
  })

  it('rates a stand-in keeper just below the opposing keeper instead of by field rating', () => {
    const star = { ...makePlayer('star', 9, 'DFC'), secondaryPosition: 'PO' as const }
    const proposal = createMatchProposal([makePlayer('keeper', 5, 'PO'), star, makePlayer('strong', 8), makePlayer('weak', 4)])
    const starSide = [proposal.teamOne, proposal.teamTwo].find(({ players }) => players.includes(star))
    expect(starSide?.players.map(({ id }) => id).sort()).toEqual(['star', 'strong'])
  })
  it('gives the team without a goalkeeper a strictly higher average, even over an exact tie', () => {
    const proposal = createMatchProposal([makePlayer('keeper', 5, 'PO'), makePlayer('a', 6), makePlayer('b', 5), makePlayer('c', 6)])
    const keeperSide = [proposal.teamOne, proposal.teamTwo].find(({ players }) => players.some(({ id }) => id === 'keeper'))!
    const otherSide = keeperSide === proposal.teamOne ? proposal.teamTwo : proposal.teamOne
    expect(otherSide.operationalRating / otherSide.players.length).toBeGreaterThan(keeperSide.operationalRating / keeperSide.players.length)
  })

  it('gives the team whose keeper plays out of a secondary position a strictly higher average', () => {
    const standIn = { ...makePlayer('stand-in', 6, 'DFC'), secondaryPosition: 'PO' as const }
    const proposal = createMatchProposal([makePlayer('keeper', 6, 'PO'), standIn,
      makePlayer('a', 7), makePlayer('b', 6), makePlayer('c', 5), makePlayer('d', 4)])
    const standInSide = [proposal.teamOne, proposal.teamTwo].find(({ players }) => players.includes(standIn))!
    const keeperSide = standInSide === proposal.teamOne ? proposal.teamTwo : proposal.teamOne
    expect(keeperSide.players.map(({ id }) => id)).toContain('keeper')
    expect(standInSide.operationalRating / standInSide.players.length).toBeGreaterThan(keeperSide.operationalRating / keeperSide.players.length)
  })

  it('evens the averages as much as possible when both teams have a primary keeper', () => {
    const proposal = createMatchProposal([makePlayer('k1', 8, 'PO'), makePlayer('k2', 4, 'PO'),
      makePlayer('a', 7), makePlayer('b', 6), makePlayer('c', 5), makePlayer('d', 4)])
    expect(proposal.balanceGap).toBe(0)
  })

  it('retains the third goalkeeper and every other selected ID in even teams', () => {
    const players = [makePlayer('g1', 7, 'PO'), makePlayer('g2', 7, 'PO'), makePlayer('g3', 7, 'PO'),
      makePlayer('a', 7), makePlayer('b', 7), makePlayer('c', 7)]
    const { teamOne, teamTwo, unassigned } = createMatchProposal(players)
    expect([teamOne.players.length, teamTwo.players.length, unassigned]).toEqual([3, 3, undefined])
    expect([...teamOne.players, ...teamTwo.players].map(({ id }) => id).sort()).toEqual(['a', 'b', 'c', 'g1', 'g2', 'g3'])
  })
  it('keeps fixed players in equal teams and benches only an unfixed player in an odd call-up', () => {
    const players = [
      makePlayer('gk-1', 9, 'PO'), makePlayer('gk-2', 8, 'PO'), makePlayer('gk-3', 7, 'PO'),
      makePlayer('a', 9), makePlayer('b', 7), makePlayer('c', 6), makePlayer('d', 8),
    ]
    const locks: TeamAssignments = new Map([['gk-1', 'teamTwo'], ['a', 'teamTwo'], ['gk-3', 'teamOne']])
    const { teamOne, teamTwo, unassigned } = createMatchProposal(players, undefined, undefined, locks)
    const one = teamOne.players.map(({ id }) => id)
    const two = teamTwo.players.map(({ id }) => id)
    expect(one).toHaveLength(3)
    expect(two).toHaveLength(3)
    expect(one).toContain('gk-3')
    expect(two).toEqual(expect.arrayContaining(['gk-1', 'a']))
    expect(unassigned && locks.has(unassigned.id)).toBe(false)
    expect([...one, ...two, unassigned?.id].sort()).toEqual(players.map(({ id }) => id).sort())
  })

  it('rejects over-capacity locks instead of assigning a fixed player elsewhere or benching them', () => {
    const players = ['a', 'b', 'c', 'd', 'e'].map((id) => makePlayer(id, 7))
    const locks = new Map([['a', 'teamOne'], ['b', 'teamOne'], ['c', 'teamOne']] as const)
    expect(() => createMatchProposal(players, undefined, undefined, locks)).toThrow(expect.objectContaining({ code: 'team-capacity' }))
  })

  it('rejects a stale lock instead of silently ignoring it', () => {
    const players = [makePlayer('a', 7), makePlayer('b', 7), { ...makePlayer('c', 7), archived: true }]
    expect(() => createMatchProposal(players, undefined, undefined, new Map([['c', 'teamTwo']]))).toThrow(expect.objectContaining({ code: 'player-unavailable' }))
  })

  it('keeps the explicit empty-lock path identical to ordinary proposals', () => {
    const players = ['a', 'b', 'c', 'd', 'e'].map((id, index) => makePlayer(id, 5 + index))
    expect(createMatchProposal(players, undefined, undefined, new Map())).toEqual(createMatchProposal(players))
  })

  it('creates equal teams and separates two goalkeepers', () => {
    const proposal = createMatchProposal([
      makePlayer('gk-1', 7, 'PO'), makePlayer('gk-2', 6, 'PO'),
      makePlayer('a', 9), makePlayer('b', 8), makePlayer('c', 7), makePlayer('d', 6),
    ])
    expect(proposal.teamOne.players).toHaveLength(3)
    expect(proposal.teamTwo.players).toHaveLength(3)
    expect(proposal.teamOne.players.some((player) => player.preferredPosition === 'PO')).toBe(true)
    expect(proposal.teamTwo.players.some((player) => player.preferredPosition === 'PO')).toBe(true)
  })

  it('leaves one player unassigned for an odd call-up', () => {
    const proposal = createMatchProposal([1, 2, 3, 4, 5].map((rating) => makePlayer(String(rating), rating)))
    expect(proposal.unassigned).toBeDefined()
    expect(proposal.teamOne.players).toHaveLength(2)
    expect(proposal.teamTwo.players).toHaveLength(2)
    expect([...proposal.teamOne.players, ...proposal.teamTwo.players, proposal.unassigned!].map(({ id }) => id).sort()).toEqual(['1', '2', '3', '4', '5'])
  })

  it('swaps a player only with a similarly rated player in a compatible position', () => {
    const selected = makePlayer('forward-7', 7, 'DC')
    const candidate = findComparableSwap(selected, [
      makePlayer('goalkeeper-7', 7, 'PO'),
      makePlayer('forward-9', 9, 'DC'),
      makePlayer('forward-7.2', 7.2, 'DC'),
    ])
    expect(candidate?.id).toBe('forward-7.2')
  })

  it('uses the 1-100 swap tolerance even when every rating is at most 10', () => {
    const player = makePlayer('low', 5, 'DC')
    expect(findComparableSwap(player, [makePlayer('other-low', 9.9, 'DC')])?.id).toBe('other-low')
  })

  it('keeps the same teams after a 10-point roster is migrated to 100 points', () => {
    const legacy = [6.1, 7.4, 5.2, 8.8, 6.6, 7.9, 4.5, 9.3, 6.9, 5.8].map((rating, index) =>
      makePlayer(`p${index}`, rating, (['PO', 'DFC', 'MC', 'DC', 'PO', 'DFI', 'MI', 'ED', 'DFD', 'MD'] as const)[index]))
    const migrated = legacy.map((player) => ({ ...player, baseRating: player.baseRating * 10, learnedRating: player.learnedRating * 10, eloSeed: player.eloSeed * 10 }))
    const teams = (proposal: ReturnType<typeof createMatchProposal>) => [proposal.teamOne, proposal.teamTwo].map(({ players }) => players.map(({ id }) => id).sort())
    expect(teams(createMatchProposal(migrated))).toEqual(teams(createMatchProposal(legacy)))
  })

  it('chooses the next comparable player if the closest opponent is fixed', () => {
    const player = makePlayer('a', 7, 'DC')
    const closest = makePlayer('b', 7, 'DC')
    const free = makePlayer('c', 7.5, 'DC')
    expect(findComparableSwap(player, [closest, free], new Map([['b', 'teamTwo']]))?.id).toBe('c')
    expect(findComparableSwap(player, [closest, free], new Map([['a', 'teamOne']]))).toBeUndefined()
  })

  it('does not force a swap when the closest compatible player is too far in rating', () => {
    expect(findComparableSwap(makePlayer('forward-70', 70, 'DC'), [makePlayer('forward-90', 90, 'DC')])).toBeUndefined()
  })

  it('scales the swap tolerance to a 100-point rating roster', () => {
    const selected = makePlayer('bates', 53.28, 'MC')
    expect(findComparableSwap(selected, [makePlayer('far', 70.07, 'MC'), makePlayer('morry', 49.12, 'MC')])?.id).toBe('morry')
    expect(findComparableSwap(selected, [makePlayer('far', 70.07, 'MC'), makePlayer('weak', 35, 'MC')])).toBeUndefined()
  })

  it('prefers a primary match, then secondary compatibility over a different primary position', () => {
    const selected = makePlayer('back', 7, 'DFC')
    const primary = makePlayer('primary', 7.5, 'DFC')
    const reserve = { ...makePlayer('reserve', 7.2, 'MC'), secondaryPosition: 'DFC' as const }
    const different = makePlayer('different', 7.1, 'DFI')
    expect(findComparableSwap(selected, [different, reserve, primary])).toBe(primary)
    expect(findComparableSwap(selected, [different, reserve])).toBe(reserve)
  })

  it('balances each exact position when compatible players are available', () => {
    const proposal = createMatchProposal(['PO', 'DFI', 'DFC', 'MC', 'DC'].flatMap((position) => [
      makePlayer(`${position}-1`, 7, position as Player['preferredPosition']),
      makePlayer(`${position}-2`, 7, position as Player['preferredPosition']),
    ]))

    expect(proposal.positionPenalty).toBe(0)
    for (const position of ['PO', 'DFI', 'DFC', 'MC', 'DC']) {
      expect(proposal.teamOne.players.filter((player) => player.preferredPosition === position)).toHaveLength(1)
      expect(proposal.teamTwo.players.filter((player) => player.preferredPosition === position)).toHaveLength(1)
    }
  })

  it('prefers a swap in the same line when the exact position is unavailable', () => {
    const selected = makePlayer('centre-back', 7, 'DFC')
    const candidate = findComparableSwap(selected, [
      makePlayer('left-back', 7.2, 'DFI'),
      makePlayer('midfielder', 7.1, 'MC'),
    ])

    expect(candidate?.id).toBe('left-back')
  })

  it('keeps positive pairs together and separates negative pairs when ratings are equal', () => {
    const chemistry = chemistryFromHistory([
      ...Array.from({ length: 4 }, () => ({ outcome: 'team_one' as const, teams: [['ana', 'bea'], ['other-one', 'other-two']] as const })),
      ...Array.from({ length: 4 }, () => ({ outcome: 'team_two' as const, teams: [['other-one', 'other-two'], ['cami', 'dani']] as const })),
      ...Array.from({ length: 4 }, () => ({ outcome: 'team_two' as const, teams: [['ana', 'cami'], ['other-one', 'other-two']] as const })),
      ...Array.from({ length: 4 }, () => ({ outcome: 'team_one' as const, teams: [['other-one', 'other-two'], ['bea', 'dani']] as const })),
    ])

    const proposal = createMatchProposal(['ana', 'bea', 'cami', 'dani'].map((id) => makePlayer(id, 7)), chemistry)
    const teams = [proposal.teamOne.players, proposal.teamTwo.players].map((team) => team.map((player) => player.id))

    expect(teams).toEqual(expect.arrayContaining([
      expect.arrayContaining(['ana', 'bea']),
      expect.arrayContaining(['cami', 'dani']),
    ]))
  })
})

describe('createParticipantProposal', () => {
  it('makes a finite private weight affect the split while retaining only identity in the result', () => {
    const roster: MatchParticipant[] = [4, 6].map((rating) => ({ kind: 'roster', player: makePlayer(String(rating), rating) }))
    expect(createParticipantProposal([...roster, { kind: 'guest', id: 'guest' }]).unassigned).toEqual({ kind: 'roster', id: '4' })
    expect(createParticipantProposal([...roster, { kind: 'guest', id: 'guest', neutralWeight: 4 }]).unassigned).toEqual({ kind: 'roster', id: '6' })
  })
  it('returns each identity exactly once, including an unassigned ID, without exposing weights', () => {
    const participants: MatchParticipant[] = [
      { kind: 'roster', player: makePlayer('same', 5) },
      { kind: 'guest', id: 'same' },
      { kind: 'guest', id: 'solo', neutralWeight: 5 },
    ]
    const { teamOne, teamTwo, unassigned } = createParticipantProposal(participants)
    expect([teamOne.length, teamTwo.length]).toEqual([1, 1])
    expect([teamOne[0], teamTwo[0], unassigned].sort((a, b) => a!.kind.localeCompare(b!.kind) || a!.id.localeCompare(b!.id))).toEqual([
      { kind: 'guest', id: 'same' }, { kind: 'guest', id: 'solo' }, { kind: 'roster', id: 'same' },
    ])
  })

  it('ignores pair history for guests while keeping roster history available', () => {
    const participants: MatchParticipant[] = ['a', 'b', 'c', 'd'].map((id) => ({ kind: 'guest', id }))
    const chemistry = chemistryFromHistory([{ outcome: 'team_one', teams: [['a', 'b'], []] }])
    expect(createParticipantProposal(participants, chemistry)).toEqual(createParticipantProposal(participants))
    const roster: MatchParticipant[] = ['a', 'b', 'c', 'd'].map((id) => ({ kind: 'roster', player: makePlayer(id, 6) }))
    expect(createParticipantProposal(roster, chemistry)).not.toEqual(createParticipantProposal(roster))
  })
})
