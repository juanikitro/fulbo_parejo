import { chemistryPairsFromHistory, type ChemistryMatch } from '../domain/chemistry'
import { buildPlayerCard, type PlayerCardModel } from '../domain/playerCard'
import type { Position } from '../domain/types'

/** Link state of one roster player, as the DT sees it. */
export type PlayerAccountStatus = {
  playerId: string
  status: 'linked' | 'pending'
  displayName: string | null
  inviteExpiresAt: string | null
}

/** A player linked to the signed-in account. */
export type MyPlayerSummary = { playerId: string; rosterId: string; rosterName: string; playerName: string; icon: string; color: string }

/** Another person in one of my matches: only name and visual identity. */
export type CardPerson = { id?: string; name: string; icon?: string; color?: string; guest?: boolean }

export type MyPlayerMatch = {
  id: string
  createdAt: string
  result: 'win' | 'loss' | 'draw'
  goalDifference: number | null
  goals: number | null
  teammates: CardPerson[]
  opponents: CardPerson[]
}

/** What a linked player receives: the band, never the rating, sigma or offsets. */
export type MyPlayerCard = {
  /** levelBandFrom: lower bound of the level band (1, 40, 50 ... 90). */
  player: { id: string; name: string; icon: string; color: string; preferredPosition?: Position; secondaryPosition?: Position; levelBandFrom: number; archived: boolean }
  rosterName: string
  matches: MyPlayerMatch[]
  /** Rating after each match rescaled to 0-100 between its own min and max: only the shape. */
  evolution: number[]
}

const PARAM = 'ficha'
const PENDING_KEY = 'fulbo-parejo-pending-ficha'
type LinkStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function buildPlayerLinkUrl(origin: string, pathname: string, token: string) {
  const url = new URL(pathname, origin)
  url.searchParams.set(PARAM, token)
  return url.toString()
}

export function buildWhatsAppPlayerLinkUrl(linkUrl: string, playerName: string) {
  const url = new URL('https://wa.me/')
  url.searchParams.set('text', `${playerName}, este es tu link para ver tu ficha en Fulbo Parejo. Abrilo, iniciá sesión con Google y vas a ver tu figurita, tu evolución y tus partidos, y vas a poder armar equipos con el plantel. Es personal y vale 3 días: ${linkUrl}`)
  return url.toString()
}

const tokenFrom = (search: string) => new URLSearchParams(search).get(PARAM)

// The Google login redirect drops the query, so the token waits in storage until it is accepted.
export function rememberPendingPlayerLink(search: string, storage: LinkStorage | null) {
  const token = tokenFrom(search)
  if (!token) return
  try { storage?.setItem(PENDING_KEY, token) } catch { /* The player opens the link again after login. */ }
}

export function readPlayerLinkToken(search: string, storage: LinkStorage | null) {
  const token = tokenFrom(search)
  if (token) return token
  try { return storage?.getItem(PENDING_KEY) ?? null } catch { return null }
}

export function clearPendingPlayerLink(storage: LinkStorage | null) {
  try { storage?.removeItem(PENDING_KEY) } catch { /* Nothing stored. */ }
}

/** Removes ?ficha= from a URL once it was handled. */
export function withoutPlayerLink(href: string) {
  const url = new URL(href)
  url.searchParams.delete(PARAM)
  return url.pathname + url.search + url.hash
}

const num = (value: unknown) => value === null || value === undefined ? null : Number(value)
const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback
const person = (value: unknown): CardPerson => {
  const row = (value ?? {}) as Record<string, unknown>
  return row.guest ? { name: text(row.name), guest: true } : { id: text(row.id), name: text(row.name), icon: text(row.icon, '⚽'), color: text(row.color, '#000000') }
}
const results = new Set(['win', 'loss', 'draw'])

/** Parses the jsonb of get_my_player_card (numerics may arrive as strings). */
export function parseMyPlayerCard(value: unknown): MyPlayerCard {
  const root = (value ?? {}) as Record<string, unknown>
  const player = (root.player ?? {}) as Record<string, unknown>
  const matches = Array.isArray(root.matches) ? root.matches as Record<string, unknown>[] : []
  return {
    player: {
      id: text(player.id), name: text(player.name), icon: text(player.icon, '⚽'), color: text(player.color, '#000000'),
      preferredPosition: (player.preferredPosition as Position | null) ?? undefined,
      secondaryPosition: (player.secondaryPosition as Position | null) ?? undefined,
      levelBandFrom: num(player.levelBandFrom) ?? 1,
      archived: player.archived === true,
    },
    rosterName: text(root.rosterName, 'Plantel'),
    matches: matches.filter((match) => results.has(match.result as string)).map((match) => ({
      id: text(match.id), createdAt: text(match.createdAt), result: match.result as MyPlayerMatch['result'],
      goalDifference: num(match.goalDifference), goals: num(match.goals),
      teammates: Array.isArray(match.teammates) ? match.teammates.map(person) : [],
      opponents: Array.isArray(match.opponents) ? match.opponents.map(person) : [],
    })),
    evolution: Array.isArray(root.evolution) ? root.evolution.map(Number).filter(Number.isFinite) : [],
  }
}

/** My matches as chemistry input: my team first. Guests never get chemistry. */
export const cardChemistryMatches = (card: MyPlayerCard): ChemistryMatch[] => card.matches.map((match) => ({
  outcome: match.result === 'draw' ? 'draw' : match.result === 'win' ? 'team_one' : 'team_two',
  teams: [[card.player.id, ...match.teammates.flatMap(({ id, guest }) => !guest && id ? [id] : [])],
    match.opponents.flatMap(({ id, guest }) => !guest && id ? [id] : [])],
}))

/** The figurita of my own card: chemistry from my matches only, which holds every pair I am in. */
export function myPlayerCardModel(card: MyPlayerCard): PlayerCardModel {
  const names = new Map(card.matches.flatMap(({ teammates, opponents }) =>
    [...teammates, ...opponents].flatMap(({ id, name, guest }) => !guest && id ? [[id, name] as const] : [])))
  const model = buildPlayerCard({
    player: { ...card.player, learnedRating: card.player.levelBandFrom }, rosterName: card.rosterName,
    history: card.matches.map(({ createdAt, result }) => ({ createdAt, result, ratingAfter: null })),
    chemistry: chemistryPairsFromHistory(cardChemistryMatches(card)), names,
  })
  return { ...model, evolution: card.evolution }
}
