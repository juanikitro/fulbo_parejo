import { demoPlayers } from '../data/demoPlayers'
import { assessmentSd, defaultPriorSd } from '../domain/initialRating'
import { previewAssessment } from '../domain/ratingAssessment'
import { RATING_SCALE } from '../domain/elo'
import type { Player, Position } from '../domain/types'
import type { ChemistryMatch } from '../domain/chemistry'
import type { HistoryPage, PlayerMatchHistoryEntry } from './repository'
import type { RosterRole } from './rosterAccess'

// Local-only backend used when Supabase is not configured: one owned roster kept in browser storage.
export const DEMO_USER_ID = 'demo-user'
export const DEMO_ROSTER_ID = 'demo-roster'
const STORAGE_KEY = 'fulbo-parejo:demo-players'
const UNAVAILABLE = 'No disponible en modo demo: conectá Supabase para guardar resultados y compartir el plantel.'

export type DemoStorage = Pick<Storage, 'getItem' | 'setItem'>
type PlayerEdit = Pick<Player, 'name' | 'preferredPosition' | 'icon' | 'color'> & {
  baseRating: number | null
  secondaryPosition?: Position | null
}

const memoryStorage = (): DemoStorage => {
  const values = new Map<string, string>()
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } }
}

const browserStorage = (): DemoStorage => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch { /* Storage can be blocked; the demo then lasts for the page only. */ }
  return memoryStorage()
}

// Demo rosters saved before the 1-100 migration are on the legacy 10-point scale
// (every base and seed at most 10, the server's criterion): convert them once.
export function upgradeLegacyDemoPlayers(players: Player[]): Player[] {
  if (!players.length || players.some((player) => Math.max(player.baseRating, player.eloSeed) > 10)) return players
  const times10 = (value: number | undefined) => value === undefined ? undefined : value * 10
  return players.map((player) => ({ ...player, baseRating: player.baseRating * 10, learnedRating: player.learnedRating * 10, eloSeed: player.eloSeed * 10,
    priorSd: player.priorSd === undefined ? undefined : Math.min(player.priorSd * 10, 100), ratingSd: times10(player.ratingSd) }))
}

export function createDemoRepository(storage: DemoStorage = browserStorage()) {
  const read = (): Player[] => {
    try {
      const saved = storage.getItem(STORAGE_KEY)
      if (saved) return upgradeLegacyDemoPlayers(JSON.parse(saved) as Player[])
    } catch { /* Corrupt demo data falls back to the seed. */ }
    return demoPlayers.map((player) => ({ ...player }))
  }
  const write = (players: Player[]) => {
    try { storage.setItem(STORAGE_KEY, JSON.stringify(players)) } catch { /* Keep working without persistence. */ }
  }
  const find = (players: Player[], playerId: string) => {
    const player = players.find(({ id }) => id === playerId)
    if (!player) throw new Error('El jugador ya no está en el plantel demo.')
    return player
  }
  const unavailable = async (..._args: unknown[]): Promise<never> => { throw new Error(UNAVAILABLE) }
  const roster = { id: DEMO_ROSTER_ID, name: 'Plantel demo', ownerId: DEMO_USER_ID }

  return {
    findExistingRosterId: async (_userId: string) => DEMO_ROSTER_ID,
    loadAccessibleRosters: async () => [roster],
    loadActiveRosterId: async (_userId: string) => DEMO_ROSTER_ID,
    saveActiveRosterId: async (_userId: string, _rosterId: string) => undefined,
    getRosterRole: async (_rosterId: string): Promise<RosterRole> => 'owner',
    loadPlayers: async (_rosterId: string) =>
      read().sort((a, b) => Number(Boolean(a.archived)) - Number(Boolean(b.archived)) || a.name.localeCompare(b.name)),
    loadProposalCatalog: async (_rosterId: string) =>
      read().map(({ id, name, icon, color, preferredPosition }) => ({ id, name, icon, color, preferredPosition })),
    createPlayer: async (_rosterId: string, player: Omit<Player, 'id' | 'archived'>) => {
      const created: Player = { ...player, name: player.name.trim(), id: `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` }
      write([...read(), created])
      return created
    },
    updatePlayer: async (playerId: string, edit: PlayerEdit) => {
      const players = read()
      const player = find(players, playerId)
      Object.assign(player, {
        name: edit.name.trim(),
        preferredPosition: edit.preferredPosition,
        icon: edit.icon,
        color: edit.color,
        ...(edit.baseRating === null ? {} : { baseRating: edit.baseRating }),
        ...(edit.secondaryPosition === undefined ? {} : { secondaryPosition: edit.secondaryPosition ?? undefined }),
      })
      write(players)
      return { ...player }
    },
    applyRatingAssessment: async (_rosterId: string, ratings: ReadonlyMap<string, number>) => {
      const players = read()
      const scale = RATING_SCALE
      const noise = assessmentSd(scale)
      for (const player of players) {
        const target = ratings.get(player.id)
        if (target === undefined) continue
        const next = previewAssessment(player.learnedRating, player.ratingSd ?? player.priorSd ?? defaultPriorSd(scale), target, noise)
        player.learnedRating = next.mean
        player.ratingSd = next.sd
      }
      write(players)
      return players.map((player) => ({ ...player }))
    },
    resetPlayerLearning: async (playerId: string) => {
      const players = read()
      const player = find(players, playerId)
      player.learnedRating = player.baseRating
      write(players)
      return { ...player }
    },
    setArchived: async (playerId: string, archived: boolean) => {
      const players = read()
      find(players, playerId).archived = archived
      write(players)
    },
    loadHistory: async (_rosterId: string, _offset?: number, _pageSize?: number): Promise<HistoryPage> => ({ entries: [], hasMore: false }),
    loadLatestPlayerOffsets: async (_rosterId: string) => new Map<string, number>(),
    loadChemistryHistory: async (_rosterId: string): Promise<ChemistryMatch[]> => [],
    loadPlayerMatchHistory: async (_rosterId: string, _playerId: string): Promise<PlayerMatchHistoryEntry[]> => [],
    listRosterAccess: async (_rosterId: string) => [{ userId: DEMO_USER_ID, displayName: 'Demo', role: 'owner' as const }],
    recordMatch: unavailable,
    recordGuestMatch: unavailable,
    manageMatchHistory: unavailable,
    createRoster: unavailable,
    renameRoster: unavailable,
    createRosterInvitation: unavailable,
    acceptRosterInvitation: unavailable,
    updateRosterAccessRole: unavailable,
    removeRosterAccess: unavailable,
    transferRosterOwnership: unavailable,
  }
}
