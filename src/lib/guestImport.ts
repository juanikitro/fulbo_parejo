import type { Player, Position } from '../domain/types'
import type { DemoStorage } from './demoRepository'
import type { GuestRepository } from './guestMode'

// Moves the guest roster into the account after login. Idempotency comes from ids chosen on the
// client and saved here before any request: a retry sends the same ids, and the server inserts
// with `on conflict (id) do nothing`, so it can never create a second roster or duplicate players.
export const importJournalKey = 'fulbo-parejo:guest-import'

export type ImportJournal = {
  version: 1
  userId: string
  rosterId: string
  rosterName: string
  players: { localId: string; remoteId: string }[]
}

export type ImportPlayerRow = {
  id: string
  name: string
  base_rating: number
  learned_rating: number
  elo_seed: number
  prior_sd: number | null
  rating_sd: number | null
  preferred_position: Position | null
  secondary_position: Position | null
  icon: string
  color: string
  archived_at: string | null
}

const randomId = () => crypto.randomUUID()

/** Same account and an unfinished import: keep its ids. Otherwise start a new import. */
export function planGuestImport(players: readonly Player[], userId: string, rosterName: string, previous: ImportJournal | null, newId: () => string = randomId): ImportJournal {
  const resume = previous?.version === 1 && previous.userId === userId ? previous : null
  const known = new Map(resume?.players.map(({ localId, remoteId }) => [localId, remoteId]))
  return {
    version: 1,
    userId,
    rosterId: resume?.rosterId ?? newId(),
    rosterName: resume?.rosterName ?? rosterName,
    players: players.map(({ id }) => ({ localId: id, remoteId: known.get(id) ?? newId() })),
  }
}

/** Initial ratings only: local assessments have no server evidence, so learning starts at the base. */
export function toImportRows(players: readonly Player[], journal: ImportJournal, now = new Date().toISOString()): ImportPlayerRow[] {
  const remote = new Map(journal.players.map(({ localId, remoteId }) => [localId, remoteId]))
  return players.flatMap((player) => {
    const id = remote.get(player.id)
    if (!id) return []
    const prior = player.priorSd ?? null
    return [{
      id,
      name: player.name.trim(),
      base_rating: player.baseRating,
      learned_rating: player.baseRating,
      elo_seed: player.baseRating,
      prior_sd: prior,
      rating_sd: prior,
      preferred_position: player.preferredPosition ?? null,
      secondary_position: player.secondaryPosition ?? null,
      icon: player.icon,
      color: player.color,
      archived_at: player.archived ? now : null,
    }]
  })
}

export function readImportJournal(storage: DemoStorage): ImportJournal | null {
  try {
    const saved = storage.getItem(importJournalKey)
    return saved ? JSON.parse(saved) as ImportJournal : null
  } catch { return null }
}

const writeJournal = (storage: DemoStorage, journal: ImportJournal) => storage.setItem(importJournalKey, JSON.stringify(journal))
const clearJournal = (storage: DemoStorage) => {
  try { if (storage.removeItem) storage.removeItem(importJournalKey); else storage.setItem(importJournalKey, '') } catch { /* Harmless: a later import of the same account reuses it. */ }
}

export type ImportRoster = (userId: string, journal: ImportJournal, rows: ImportPlayerRow[]) => Promise<void>

/**
 * Imports the guest roster into `userId`'s account. Throws (keeping local data and the journal)
 * when the server fails; a later call resumes with the same ids. Returns null with nothing to import.
 */
export async function runGuestImport({ storage, guest, userId, rosterName, importRoster, newId }: {
  storage: DemoStorage
  guest: GuestRepository
  userId: string
  rosterName: string
  importRoster: ImportRoster
  newId?: () => string
}): Promise<{ rosterId: string; players: number } | null> {
  const players = guest.readAll()
  if (!players.length) return null
  const journal = planGuestImport(players, userId, rosterName, readImportJournal(storage), newId)
  // Without a saved journal a retry could not prove what was already sent, so do not send anything.
  writeJournal(storage, journal)
  await importRoster(userId, journal, toImportRows(players, journal))
  guest.clear()
  clearJournal(storage)
  return { rosterId: journal.rosterId, players: players.length }
}

/** Forget the local roster without importing it (the visitor chose to discard it). */
export function discardGuestRoster(storage: DemoStorage, guest: GuestRepository) {
  guest.clear()
  clearJournal(storage)
}
