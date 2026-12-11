import { describe, expect, it, vi } from 'vitest'
import type { Player } from '../domain/types'
import type { DemoStorage } from './demoRepository'
import { importJournalKey, planGuestImport, runGuestImport, toImportRows, type ImportJournal, type ImportPlayerRow } from './guestImport'
import { createGuestRepository } from './guestMode'

const memoryStorage = (): DemoStorage & { values: Map<string, string> } => {
  const values = new Map<string, string>()
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: (key) => { values.delete(key) } }
}

const ana: Player = { id: 'local-a', name: 'Ana', baseRating: 62, learnedRating: 70, eloSeed: 62, priorSd: 9, ratingSd: 4, preferredPosition: 'PO', secondaryPosition: 'DFC', icon: '🧤', color: '#a855f7' }
const beto: Player = { id: 'local-b', name: 'Beto', baseRating: 48, learnedRating: 48, eloSeed: 48, icon: '⚽', color: '#ff6b35', archived: true }

const counter = () => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` }

// Server double with the same semantics as the real upserts: insert ... on conflict (id) do nothing.
function fakeServer() {
  const rosters = new Map<string, { owner: string; name: string }>()
  const players = new Map<string, ImportPlayerRow & { roster_id: string }>()
  const apply = async (userId: string, journal: ImportJournal, rows: ImportPlayerRow[]) => {
    if (!rosters.has(journal.rosterId)) rosters.set(journal.rosterId, { owner: userId, name: journal.rosterName })
    for (const row of rows) if (!players.has(row.id)) players.set(row.id, { ...row, roster_id: journal.rosterId })
  }
  return { rosters, players, apply, importRoster: vi.fn(apply) }
}

describe('guest import mapping', () => {
  it('maps initial ratings, positions, identity and archive state; learned history starts over', () => {
    const journal = planGuestImport([ana, beto], 'user-1', 'Mi plantel', null, counter())
    expect(journal).toEqual({ version: 1, userId: 'user-1', rosterId: '00000000-0000-4000-8000-000000000001', rosterName: 'Mi plantel', players: [
      { localId: 'local-a', remoteId: '00000000-0000-4000-8000-000000000002' },
      { localId: 'local-b', remoteId: '00000000-0000-4000-8000-000000000003' },
    ] })
    expect(toImportRows([ana, beto], journal, '2026-12-11T12:00:00.000Z')).toEqual([
      { id: '00000000-0000-4000-8000-000000000002', name: 'Ana', base_rating: 62, learned_rating: 62, elo_seed: 62, prior_sd: 9, rating_sd: 9,
        preferred_position: 'PO', secondary_position: 'DFC', icon: '🧤', color: '#a855f7', archived_at: null },
      { id: '00000000-0000-4000-8000-000000000003', name: 'Beto', base_rating: 48, learned_rating: 48, elo_seed: 48, prior_sd: null, rating_sd: null,
        preferred_position: null, secondary_position: null, icon: '⚽', color: '#ff6b35', archived_at: '2026-12-11T12:00:00.000Z' },
    ])
  })

  it('reuses the ids of an unfinished import of the same account, and starts over for another account', () => {
    const first = planGuestImport([ana], 'user-1', 'Mi plantel', null, counter())
    const again = planGuestImport([ana, beto], 'user-1', 'Otro nombre', first, counter())
    expect(again.rosterId).toBe(first.rosterId)
    expect(again.rosterName).toBe('Mi plantel')
    expect(again.players[0]).toEqual(first.players[0])
    expect(again.players).toHaveLength(2)
    expect(new Set(again.players.map(({ remoteId }) => remoteId)).size).toBe(2)

    const other = planGuestImport([ana], 'user-2', 'Mi plantel', first, () => 'fresh-id')
    expect(other.rosterId).toBe('fresh-id')
    expect(other.userId).toBe('user-2')
  })
})

describe('runGuestImport', () => {
  it('saves the journal before calling the server and clears local data only after success', async () => {
    const storage = memoryStorage()
    const guest = createGuestRepository(storage)
    await guest.replacePlayers([ana, beto])
    const server = fakeServer()
    server.importRoster.mockImplementationOnce(async () => {
      expect(storage.values.get(importJournalKey)).toBeTruthy()
      expect(guest.countPlayers()).toBe(2)
    })

    const result = await runGuestImport({ storage, guest, userId: 'user-1', rosterName: 'Mi plantel', importRoster: server.importRoster, newId: counter() })

    expect(result).toEqual({ rosterId: '00000000-0000-4000-8000-000000000001', players: 2 })
    expect(guest.countPlayers()).toBe(0)
    expect(storage.values.has(importJournalKey)).toBe(false)
  })

  it('keeps local data after a failure and a retry never duplicates the roster or its players', async () => {
    const storage = memoryStorage()
    const guest = createGuestRepository(storage)
    await guest.replacePlayers([ana, beto])
    const server = fakeServer()
    // The server committed but the response was lost: the worst case for duplicates.
    server.importRoster.mockImplementationOnce(async (...args) => {
      await server.apply(...args)
      throw new Error('network down')
    })
    const ids = counter()

    await expect(runGuestImport({ storage, guest, userId: 'user-1', rosterName: 'Mi plantel', importRoster: server.importRoster, newId: ids })).rejects.toThrow('network down')
    expect(guest.countPlayers()).toBe(2)
    expect(storage.values.has(importJournalKey)).toBe(true)

    await runGuestImport({ storage, guest, userId: 'user-1', rosterName: 'Mi plantel', importRoster: server.importRoster, newId: ids })
    await runGuestImport({ storage, guest, userId: 'user-1', rosterName: 'Mi plantel', importRoster: server.importRoster, newId: ids })

    expect(server.rosters.size).toBe(1)
    expect(server.players.size).toBe(2)
    expect(server.importRoster).toHaveBeenCalledTimes(2)
    expect(guest.countPlayers()).toBe(0)
  })

  it('does nothing when there is no local roster to save', async () => {
    const storage = memoryStorage()
    const server = fakeServer()
    expect(await runGuestImport({ storage, guest: createGuestRepository(storage), userId: 'user-1', rosterName: 'Mi plantel', importRoster: server.importRoster })).toBeNull()
    expect(server.importRoster).not.toHaveBeenCalled()
  })
})
