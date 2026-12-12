import { describe, expect, it, vi } from 'vitest'
import { createPlayer, deleteMyAccount, loadAccountDeletionPreview, latestPlayerOffsets, loadPlayers, manageMatchHistory, recordGuestMatch, toChemistryHistory, toHistoryEntries, toHistoryPage, toPlayerMatchHistoryEntries, updatePlayer, type HistoryEntry } from './repository'

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: { from, rpc } }))

it('selects, creates and clears the secondary position through the player repository', async () => {
  const row = { id: 'p1', name: 'Ana', base_rating: 6, learned_rating: 6, elo_seed: 6, preferred_position: 'DFC', secondary_position: 'PO', icon: '⚽', color: '#000', archived_at: null }
  const read = vi.fn().mockReturnValue({ eq: () => ({ order: () => ({ order: () => ({ data: [row] }) }) }) })
  const create = vi.fn().mockReturnValue({ select: () => ({ single: () => ({ data: row }) }) })
  rpc.mockReturnValueOnce({ single: () => ({ data: row }) })
    .mockReturnValueOnce({ single: () => ({ data: { ...row, secondary_position: null, base_rating: 8, learned_rating: 9 } }) })
  from.mockReturnValue({ select: read, insert: create })
  const player = { name: 'Ana', baseRating: 6, learnedRating: 6, eloSeed: 6, preferredPosition: 'DFC' as const, icon: '⚽', color: '#000' }

  expect((await loadPlayers('r1'))[0].secondaryPosition).toBe('PO')
  expect(read.mock.calls[0][0].split(',')).toContain('secondary_position')
  expect((await createPlayer('r1', { ...player, secondaryPosition: 'PO' })).secondaryPosition).toBe('PO')
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ roster_id: 'r1', secondary_position: 'PO' }))
  expect((await updatePlayer('p1', { ...player, baseRating: null })).secondaryPosition).toBe('PO')
  expect(rpc).toHaveBeenNthCalledWith(1, 'update_roster_player', {
    p_player_id: 'p1', p_name: 'Ana', p_base_rating: null, p_preferred_position: 'DFC', p_icon: '⚽', p_color: '#000',
  })
  const updated = await updatePlayer('p1', { ...player, baseRating: 8, secondaryPosition: null })
  expect(rpc).toHaveBeenNthCalledWith(2, 'update_roster_player', {
    p_player_id: 'p1', p_name: 'Ana', p_base_rating: 8, p_preferred_position: 'DFC', p_icon: '⚽', p_color: '#000',
    p_secondary_position: null, p_set_secondary_position: true,
  })
  expect(updated).toMatchObject({ baseRating: 8, learnedRating: 9 })
  expect(updated.secondaryPosition).toBeUndefined()
})

describe('toHistoryEntries', () => {
  it('keeps a completed match when Supabase embeds its one-to-one result as an object', () => {
    expect(toHistoryEntries([{
      id: 'match-1',
      created_at: '2026-07-31T12:00:00.000Z',
      match_results: { outcome: 'team_one', goal_difference: 2 },
      match_participants: [],
    }])).toEqual([{
      id: 'match-1',
      createdAt: '2026-07-31T12:00:00.000Z',
      outcome: 'team_one',
      goalDifference: 2,
      playerOffsets: [],
      guests: [],
    }])
  })

  it('keeps each player Elo offset from the match history', () => {
    expect(toHistoryEntries([{
      id: 'match-2',
      created_at: '2026-07-31T13:00:00.000Z',
      match_results: { outcome: 'team_two', goal_difference: null },
      match_participants: [{ rating_offset: '-0.18', performance_rating: 1, players: { id: 'nico', name: 'Nico' } }],
    }] as unknown as Parameters<typeof toHistoryEntries>[0])).toEqual([{
      id: 'match-2',
      createdAt: '2026-07-31T13:00:00.000Z',
      outcome: 'team_two',
      goalDifference: null,
      playerOffsets: [{ playerId: 'nico', playerName: 'Nico', offset: -0.18, performanceRating: 1 }],
      guests: [],
    }])
  })

  it('keeps the rating after the match and its uncertainty when the row carries them', () => {
    const [entry] = toHistoryEntries([{
      id: 'match-3', created_at: '2026-12-11T20:00:00.000Z', match_results: { outcome: 'team_one', goal_difference: 1 },
      match_participants: [
        { team: 1, ordinal: 0, rating_offset: '-0.24', rating_after: '52.3100', rating_sd_after: '4.1200', performance_rating: -1, players: { id: 'darda', name: 'Darda' } },
        { team: 2, ordinal: 0, rating_offset: '0.1', rating_after: null, rating_sd_after: null, performance_rating: 0, players: { id: 'juani', name: 'Juani' } },
      ],
    }] as unknown as Parameters<typeof toHistoryEntries>[0])
    expect(entry.playerOffsets[0]).toMatchObject({ playerId: 'darda', offset: -0.24, ratingAfter: 52.31, ratingSdAfter: 4.12 })
    expect(entry.playerOffsets[1]).toMatchObject({ playerId: 'juani', ratingAfter: null, ratingSdAfter: null })
  })

  it('uses each player’s most recent match offset', () => {
    const history: HistoryEntry[] = [
      { id: 'new', createdAt: '2026-07-31T13:00:00.000Z', outcome: 'team_one', goalDifference: null, playerOffsets: [{ playerId: 'nico', playerName: 'Nico', offset: 0.18, performanceRating: 0 }] },
      { id: 'old', createdAt: '2026-07-30T13:00:00.000Z', outcome: 'team_two', goalDifference: null, playerOffsets: [{ playerId: 'nico', playerName: 'Nico', offset: -0.12, performanceRating: 0 }, { playerId: 'juan', playerName: 'Juan', offset: -0.12, performanceRating: 0 }] },
    ]

    expect(latestPlayerOffsets(history)).toEqual(new Map([['nico', 0.18], ['juan', -0.12]]))
  })
})

describe('toHistoryPage', () => {
  it('keeps one extra row only as a pagination signal', () => {
    const rows: Parameters<typeof toHistoryPage>[0] = [
      { id: 'new', created_at: '2026-08-03T12:00:00.000Z', match_results: { outcome: 'team_one', goal_difference: null }, match_participants: [] },
      { id: 'old', created_at: '2026-08-02T12:00:00.000Z', match_results: { outcome: 'draw', goal_difference: null }, match_participants: [] },
    ]

    expect(toHistoryPage(rows, 1)).toEqual({
      entries: [{ id: 'new', createdAt: '2026-08-03T12:00:00.000Z', outcome: 'team_one', goalDifference: null, playerOffsets: [], guests: [] }],
      hasMore: true,
    })
  })
})

describe('toChemistryHistory', () => {
  it('keeps the two sides of a completed match without relying on player names', () => {
    expect(toChemistryHistory([{
      match_results: { outcome: 'team_two' },
      match_participants: [{ player_id: 'ana', team: 1 }, { player_id: 'bea', team: 1 }, { player_id: 'cami', team: 2 }],
    }])).toEqual([{
      outcome: 'team_two',
      teams: [['ana', 'bea'], ['cami']],
    }])
  })
})

describe('toPlayerMatchHistoryEntries', () => {
  it('distinguishes a known zero from an unknown goal count', () => {
    const matches = { created_at: '2026-07-30T13:00:00.000Z', match_results: { outcome: 'draw' as const, goal_difference: null } }
    const base = { team: 1 as const, rating_offset: '0', performance_rating: 0 as const, matches }
    const entries = toPlayerMatchHistoryEntries([
      { ...base, match_id: 'match-a', goals: 0 },
      { ...base, match_id: 'match-b', goals: null },
    ] as Parameters<typeof toPlayerMatchHistoryEntries>[0])
    expect(entries.map(({ id, goals }) => [id, goals])).toEqual([['match-b', null], ['match-a', 0]])
  })

  it('maps the result from the participant team and sorts newest first', () => {
    expect(toPlayerMatchHistoryEntries([{
      match_id: 'old', team: 2, rating_offset: '-0.12', performance_rating: 2,
      matches: { created_at: '2026-07-30T13:00:00.000Z', match_results: { outcome: 'team_one', goal_difference: 1 } },
    }, {
      match_id: 'new', team: 1, rating_offset: '0.18', rating_after: '61.50', rating_sd_after: '6.25', performance_rating: 1,
      matches: { created_at: '2026-07-31T13:00:00.000Z', match_results: { outcome: 'team_one', goal_difference: 2 } },
    }] as Parameters<typeof toPlayerMatchHistoryEntries>[0])).toEqual([
      { id: 'new', createdAt: '2026-07-31T13:00:00.000Z', result: 'win', goalDifference: 2, offset: 0.18, performanceRating: 1, ratingAfter: 61.5, ratingSdAfter: 6.25 },
      { id: 'old', createdAt: '2026-07-30T13:00:00.000Z', result: 'loss', goalDifference: 1, offset: -0.12, performanceRating: 2, ratingAfter: null, ratingSdAfter: null },
    ])
  })
})
describe('manageMatchHistory', () => {
  it('keeps legacy edits on the existing RPC and uses the additive RPC only for replacements', async () => {
    vi.clearAllMocks()
    rpc.mockReturnValue({ error: null })
    await manageMatchHistory('match-1', 'edit', 'draw', undefined, new Map([['a', 0]]))
    expect(rpc).toHaveBeenNthCalledWith(1, 'manage_match_history_with_performance', {
      p_match_id: 'match-1', p_outcome: 'draw', p_goal_difference: null,
      p_performance_ratings: [{ player_id: 'a', performance_rating: 0 }],
    })

    await manageMatchHistory('match-1', 'edit', 'draw', undefined, new Map([['c', 0]]), new Map([['c', null]]), [
      { outgoingPlayerId: 'a', incomingPlayerId: 'c', team: 1, ordinal: 0 },
    ])
    expect(rpc).toHaveBeenNthCalledWith(2, 'replace_match_history_players_with_performance', {
      p_match_id: 'match-1', p_outcome: 'draw', p_goal_difference: null,
      p_performance_ratings: [{ player_id: 'c', performance_rating: 0, goals: null }],
      p_substitutions: [{ outgoing_player_id: 'a', incoming_player_id: 'c', team: 1, ordinal: 0 }],
    })
  })
})

describe('guest match results', () => {
  const roster = (id: string) => ({ kind: 'roster' as const, id, name: id, icon: '⚽', color: '#000' })
  const guest = (id: string, name: string) => ({ kind: 'guest' as const, id: `guest:${id}` as const, name, icon: '👤', color: '#d9d4bf' })

  it('records a mixed match through record_match_with_guests without leaking guest ids', async () => {
    rpc.mockReset()
    rpc.mockResolvedValueOnce({ data: 'match-9', error: null })
    const proposal = { kind: 'guest-match' as const,
      teamOne: { name: 'Claro', players: [roster('a'), guest('g1', 'Luz')] },
      teamTwo: { name: 'Oscuro', players: [roster('b'), guest('g2', 'Beto')] },
      unassigned: guest('g3', 'Ana') }
    const id = await recordGuestMatch('r1', proposal, 'teamTwo', 2,
      new Map([['a', 1 as const], ['b', 0 as const], ['guest:g1', 2 as const]]),
      new Map<string, number | null>([['a', 3], ['guest:g1', 0], ['guest:g2', null]]))
    expect(id).toBe('match-9')
    expect(rpc).toHaveBeenCalledWith('record_match_with_guests', {
      p_roster_id: 'r1', p_team_one: ['a'], p_team_two: ['b'], p_unassigned_player_id: null,
      p_outcome: 'team_two', p_goal_difference: 2,
      p_performance_ratings: [{ player_id: 'a', performance_rating: 1, goals: 3 }, { player_id: 'b', performance_rating: 0 }],
      p_guests: [{ name: 'Luz', team: 1, goals: 0 }, { name: 'Beto', team: 2, goals: null }, { name: 'Ana', team: null }],
    })
  })

  it('maps match_guests rows into sorted history guests', () => {
    const [entry] = toHistoryEntries([{
      id: 'm', created_at: '2026-07-31T12:00:00.000Z', match_results: { outcome: 'draw', goal_difference: null }, match_participants: [],
      match_guests: [{ name: 'Ana', team: null, ordinal: 1, goals: null }, { name: 'Beto', team: 2, ordinal: 1, goals: 1 }, { name: 'Luz', team: 1, ordinal: 2, goals: 0 }, { name: 'Zoe', team: 1, ordinal: 1, goals: null }],
    }])
    expect(entry.guests).toEqual([{ name: 'Zoe', team: 1, goals: null }, { name: 'Luz', team: 1, goals: 0 }, { name: 'Beto', team: 2, goals: 1 }, { name: 'Ana', team: null, goals: null }])
    expect(toHistoryEntries([{ id: 'x', created_at: 'd', match_results: { outcome: 'draw', goal_difference: null }, match_participants: [] }])[0].guests).toEqual([])
  })
})

describe('account deletion', () => {
  it('reads the preview and deletes with the confirmation word through the RPCs', async () => {
    vi.clearAllMocks()
    rpc.mockReturnValueOnce({ data: [{ roster_id: 'a', roster_name: 'Shared', outcome: 'transfer', new_owner_name: 'Ana' }], error: null })
    await expect(loadAccountDeletionPreview()).resolves.toEqual([{ rosterId: 'a', rosterName: 'Shared', outcome: 'transfer', newOwnerName: 'Ana' }])
    expect(rpc).toHaveBeenNthCalledWith(1, 'account_deletion_preview')

    rpc.mockReturnValueOnce({ error: null })
    await deleteMyAccount()
    expect(rpc).toHaveBeenNthCalledWith(2, 'delete_my_account', { p_confirmation: 'BORRAR' })
  })

  it('surfaces RPC errors', async () => {
    vi.clearAllMocks()
    rpc.mockReturnValueOnce({ error: new Error('boom') })
    await expect(deleteMyAccount()).rejects.toThrow('boom')
  })
})

describe('linked player accounts', () => {
  it('calls the player link RPCs with their exact parameters and maps their rows', async () => {
    const { acceptPlayerLink, createPlayerLink, listMyPlayers, listPlayerAccounts, loadMyPlayerCard, unlinkPlayerAccount } = await import('./repository')
    rpc.mockReset()
    rpc.mockResolvedValueOnce({ data: [{ token: 't', expires_at: '2026-12-14T00:00:00Z' }], error: null })
      .mockResolvedValueOnce({ data: 'player-1', error: null })
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: [{ player_id: 'player-1', status: 'linked', display_name: 'Ana G', invite_expires_at: null }], error: null })
      .mockResolvedValueOnce({ data: [{ player_id: 'player-1', roster_id: 'r', roster_name: 'Jueves', player_name: 'Ana', icon: 'A', color: '#f00' }], error: null })
      .mockResolvedValueOnce({ data: { player: { id: 'player-1', name: 'Ana', icon: 'A', color: '#f00', levelBandFrom: 60, archived: false }, rosterName: 'Jueves', matches: [], evolution: [] }, error: null })
    expect(await createPlayerLink('player-1')).toEqual({ token: 't', expires_at: '2026-12-14T00:00:00Z' })
    expect(await acceptPlayerLink('t')).toBe('player-1')
    await unlinkPlayerAccount('player-1')
    expect(await listPlayerAccounts('r')).toEqual([{ playerId: 'player-1', status: 'linked', displayName: 'Ana G', inviteExpiresAt: null }])
    expect(await listMyPlayers()).toEqual([{ playerId: 'player-1', rosterId: 'r', rosterName: 'Jueves', playerName: 'Ana', icon: 'A', color: '#f00' }])
    expect((await loadMyPlayerCard('player-1')).player.levelBandFrom).toBe(60)
    expect(rpc.mock.calls).toEqual([
      ['create_player_link', { p_player_id: 'player-1' }],
      ['accept_player_link', { p_token: 't' }],
      ['unlink_player_account', { p_player_id: 'player-1' }],
      ['list_player_accounts', { p_roster_id: 'r' }],
      ['list_my_players'],
      ['get_my_player_card', { p_player_id: 'player-1' }],
    ])
  })

  it('surfaces RPC errors instead of an empty card', async () => {
    const { loadMyPlayerCard } = await import('./repository')
    rpc.mockReset()
    rpc.mockResolvedValueOnce({ data: null, error: new Error('No tenés acceso a esta ficha.') })
    await expect(loadMyPlayerCard('other')).rejects.toThrow('No tenés acceso')
  })
})
