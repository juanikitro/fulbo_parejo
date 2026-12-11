import { demoMatches, demoMatchResult } from '../data/demoMatches'
import { demoPlayers } from '../data/demoPlayers'
import { assessmentSd, defaultPriorSd } from '../domain/initialRating'
import { previewAssessment } from '../domain/ratingAssessment'
import { normalizedEvolution, ratingBandFrom } from '../domain/playerCard'
import { RATING_SCALE } from '../domain/elo'
import type { Player, Position } from '../domain/types'
import type { ChemistryMatch } from '../domain/chemistry'
import type { HistoryPage, PlayerMatchHistoryEntry } from './repository'
import type { RosterRole } from './rosterAccess'
import type { MyPlayerCard, MyPlayerSummary, PlayerAccountStatus } from './playerLink'

// Local-only backend used when Supabase is not configured: one owned roster kept in browser storage.
export const DEMO_USER_ID = 'demo-user'
export const DEMO_ROSTER_ID = 'demo-roster'
const STORAGE_KEY = 'fulbo-parejo:demo-players'
const UNAVAILABLE = 'No disponible en modo demo: conectá Supabase para guardar resultados y compartir el plantel.'

export type DemoStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>
export type LocalRosterOptions = {
  /** Browser storage key of the roster; guest mode uses its own key so the dev demo stays untouched. */
  storageKey?: string
  /** `sample` seeds the demo players when nothing is saved yet; `empty` starts with no players. */
  seed?: 'sample' | 'empty'
  rosterId?: string
  rosterName?: string
  userId?: string
  /** Message for the actions that need the server (results, sharing, more rosters). */
  unavailableMessage?: string
}
type PlayerEdit = Pick<Player, 'name' | 'preferredPosition' | 'icon' | 'color'> & {
  baseRating: number | null
  secondaryPosition?: Position | null
}

const memoryStorage = (): DemoStorage => {
  const values = new Map<string, string>()
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } }
}

export const browserStorage = (): DemoStorage => {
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

// The demo account is linked to Santi, so "Mi ficha" can be tried without a backend.
export const DEMO_LINKED_PLAYER_ID = '5'

// A plausible path from the seed to the current mean, one point per match played.
function demoPlayerHistory(player: Player): PlayerMatchHistoryEntry[] {
  const played = demoMatches.filter((match) => demoMatchResult(match, player.id))
  let previous = player.eloSeed
  return played.map((match, index) => {
    const progress = (index + 1) / played.length
    const wiggle = index === played.length - 1 ? 0 : Math.sin((index + 1) * 2.3) * 1.2
    const ratingAfter = Math.round((player.eloSeed + (player.learnedRating - player.eloSeed) * progress + wiggle) * 100) / 100
    const offset = Math.round((ratingAfter - previous) * 100) / 100
    previous = ratingAfter
    const sd = player.ratingSd ?? defaultPriorSd(RATING_SCALE)
    return { id: match.id, createdAt: match.createdAt, result: demoMatchResult(match, player.id)!, goalDifference: match.goalDifference, offset,
      performanceRating: 0 as const, goals: match.goals?.[player.id] ?? null, ratingAfter, ratingSdAfter: Math.round((sd + (1 - progress) * 4) * 100) / 100 }
  }).reverse()
}

export function createDemoRepository(storage: DemoStorage = browserStorage(), options: LocalRosterOptions = {}) {
  const storageKey = options.storageKey ?? STORAGE_KEY
  const rosterId = options.rosterId ?? DEMO_ROSTER_ID
  const userId = options.userId ?? DEMO_USER_ID
  // Sample matches and the linked "Mi ficha" account belong to the dev demo roster only.
  const demoFixtures = storageKey === STORAGE_KEY
  const read = (): Player[] => {
    try {
      const saved = storage.getItem(storageKey)
      if (saved) return upgradeLegacyDemoPlayers(JSON.parse(saved) as Player[])
    } catch { /* Corrupt demo data falls back to the seed. */ }
    return options.seed === 'empty' ? [] : demoPlayers.map((player) => ({ ...player }))
  }
  const write = (players: Player[]) => {
    try { storage.setItem(storageKey, JSON.stringify(players)) } catch { /* Keep working without persistence. */ }
  }
  const find = (players: Player[], playerId: string) => {
    const player = players.find(({ id }) => id === playerId)
    if (!player) throw new Error('El jugador ya no está en el plantel demo.')
    return player
  }
  const unavailableMessage = options.unavailableMessage ?? UNAVAILABLE
  const unavailable = async (..._args: unknown[]): Promise<never> => { throw new Error(unavailableMessage) }
  const roster = { id: rosterId, name: options.rosterName ?? 'Plantel demo', ownerId: userId }

  return {
    /** Every stored player, archived included, in storage order (used by the guest import). */
    readAll: () => read(),
    countPlayers: () => read().length,
    replacePlayers: async (players: Player[]) => { write(players.map((player) => ({ ...player }))) },
    clear: () => {
      try { if (storage.removeItem) storage.removeItem(storageKey); else storage.setItem(storageKey, '[]') } catch { /* Nothing else to clear. */ }
    },
    findExistingRosterId: async (_userId: string) => rosterId,
    loadAccessibleRosters: async () => [roster],
    loadActiveRosterId: async (_userId: string) => rosterId,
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
    loadChemistryHistory: async (_rosterId: string): Promise<ChemistryMatch[]> => !demoFixtures ? [] : demoMatches.map(({ outcome, teams }) => ({ outcome, teams })),
    loadPlayerMatchHistory: async (_rosterId: string, playerId: string): Promise<PlayerMatchHistoryEntry[]> => {
      const player = read().find(({ id }) => id === playerId)
      return player && demoFixtures ? demoPlayerHistory(player) : []
    },
    listPlayerAccounts: async (_rosterId: string): Promise<PlayerAccountStatus[]> => !demoFixtures ? [] : [
      { playerId: DEMO_LINKED_PLAYER_ID, status: 'linked', displayName: 'Santi (cuenta demo)', inviteExpiresAt: null },
    ],
    listMyPlayers: async (): Promise<MyPlayerSummary[]> => {
      const player = read().find(({ id }) => id === DEMO_LINKED_PLAYER_ID)
      return player && demoFixtures ? [{ playerId: player.id, rosterId, rosterName: roster.name, playerName: player.name, icon: player.icon, color: player.color }] : []
    },
    loadMyPlayerCard: async (playerId: string): Promise<MyPlayerCard> => {
      const players = read()
      const player = demoFixtures && playerId === DEMO_LINKED_PLAYER_ID ? players.find(({ id }) => id === playerId) : undefined
      if (!player) throw new Error('No tenés acceso a esta ficha.')
      const byId = new Map(players.map((entry) => [entry.id, entry]))
      const people = (ids: readonly string[]) => ids.flatMap((id) => { const entry = byId.get(id); return entry ? [{ id, name: entry.name, icon: entry.icon, color: entry.color }] : [] })
      const history = new Map(demoPlayerHistory(player).map((entry) => [entry.id, entry]))
      return {
        player: { id: player.id, name: player.name, icon: player.icon, color: player.color, preferredPosition: player.preferredPosition, secondaryPosition: player.secondaryPosition, levelBandFrom: ratingBandFrom(player.learnedRating), archived: Boolean(player.archived) },
        rosterName: roster.name,
        matches: demoMatches.filter((match) => history.has(match.id)).map((match) => {
          const entry = history.get(match.id)!
          const mine = match.teams[0].includes(player.id) ? 0 : 1
          return { id: match.id, createdAt: match.createdAt, result: entry.result, goalDifference: match.goalDifference, goals: entry.goals ?? null,
            teammates: people(match.teams[mine].filter((id) => id !== player.id)), opponents: people(match.teams[1 - mine]) }
        }),
        evolution: normalizedEvolution(demoMatches.flatMap((match) => history.get(match.id)?.ratingAfter ?? [])),
      }
    },
    createPlayerLink: unavailable,
    acceptPlayerLink: unavailable,
    unlinkPlayerAccount: unavailable,
    listRosterAccess: async (_rosterId: string) => [{ userId, displayName: 'Demo', role: 'owner' as const }],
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
    loadAccountDeletionPreview: unavailable,
    deleteMyAccount: unavailable,
  }
}
