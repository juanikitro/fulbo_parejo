/**
 * Matches a parsed WhatsApp list against the roster and models the organizer's review.
 * Only exact (normalized) matches are taken automatically; anything merely similar waits for a decision.
 */
import { listNameMaxLength, normalizePlayerName, type ListEntry, type ParsedList } from './whatsappList'
import type { Player, Position } from './types'

type RosterName = Pick<Player, 'id' | 'name'>

export type MatchReason = 'same-name' | 'initial' | 'first-name' | 'nickname' | 'prefix' | 'typo'
export type MatchCandidate = { playerId: string; reason: MatchReason; score: number }
export type ListMatch = { kind: 'exact'; playerId: string } | { kind: 'similar'; candidates: MatchCandidate[] } | { kind: 'unknown' }

export type ListDecision =
  | { kind: 'player'; playerId: string }
  | { kind: 'create'; name: string; rating: string; position: Position | '' }
  | { kind: 'guest'; name: string }
  | { kind: 'ignore' }
  | { kind: 'pending' }

export type ReviewRow = { entry: ListEntry; match: ListMatch; decision: ListDecision }

export const maxCandidates = 4

// Groups of names Argentine groups use interchangeably (normalized). A name may sit in several groups.
const nicknameGroups: readonly (readonly string[])[] = [
  ['ignacio', 'nacho', 'iñaki', 'inaki'], ['jose', 'pepe', 'pepo'], ['francisco', 'fran', 'pancho', 'panchi', 'frank'],
  ['luis', 'lucho'], ['luciano', 'lucho', 'luchi'], ['enrique', 'quique'], ['alberto', 'beto'], ['roberto', 'beto', 'tito'],
  ['guillermo', 'guille', 'willy'], ['tomas', 'tomi', 'tommy'], ['nicolas', 'nico'], ['federico', 'fede'], ['santiago', 'santi'],
  ['matias', 'mati'], ['joaquin', 'joaco'], ['juan', 'juancho', 'juanchi', 'juani', 'juancito'], ['manuel', 'manu', 'manolo'],
  ['rodrigo', 'rodri'], ['gonzalo', 'gonza', 'gonchi'], ['maximiliano', 'maxi'], ['sebastian', 'seba'], ['facundo', 'facu'],
  ['agustin', 'agus'], ['patricio', 'pato'], ['leandro', 'lean', 'lea'], ['alejandro', 'ale', 'alejo'], ['eduardo', 'edu', 'lalo'],
  ['gustavo', 'gus', 'tavo'], ['ezequiel', 'eze', 'equi'], ['emiliano', 'emi'], ['cristian', 'christian', 'cris'], ['daniel', 'dani'],
  ['martin', 'tincho', 'martu'], ['jeronimo', 'jero'], ['bautista', 'bauti'], ['valentin', 'valen'], ['ramiro', 'rama'],
  ['lautaro', 'lauti'], ['julian', 'juli'], ['marcelo', 'chelo'], ['hernan', 'herni'], ['fernando', 'fer', 'nando'],
  ['german', 'ger'], ['ricardo', 'richard', 'richi'], ['mauricio', 'mauri'], ['gabriel', 'gabi'], ['andres', 'andy'],
  ['santino', 'santi'], ['benjamin', 'benja'], ['maximo', 'maxi'], ['franco', 'fran'], ['emanuel', 'ema', 'manu'],
]

const nicknames = (() => {
  const map = new Map<string, Set<string>>()
  for (const group of nicknameGroups) for (const name of group) {
    const set = map.get(name) ?? new Set<string>()
    for (const other of group) if (other !== name) set.add(other)
    map.set(name, set)
  }
  return map
})()

const areNicknames = (a: string, b: string) => nicknames.get(a)?.has(b) ?? false

const isPrefixName = (a: string, b: string) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (short.length < 3 || short === long) return false
  if (long.startsWith(short)) return true
  let common = 0
  while (common < short.length && short[common] === long[common]) common++
  return common >= 4 && short.length - common <= 2
}

/** Optimal string alignment distance (Damerau–Levenshtein with adjacent transpositions). */
export function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0))
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1
    let value = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, rows[i - 2]![j - 2]! + 1)
    rows[i]![j] = value
  }
  return rows[a.length]![b.length]!
}

const firstNamesMatch = (a: string, b: string) => a === b || areNicknames(a, b)

function similarity(entry: string, player: string): { reason: MatchReason; score: number } | null {
  const a = entry.split(' ')
  const b = player.split(' ')
  const [aFirst, bFirst] = [a[0]!, b[0]!]
  const aCompact = a.join('')
  const bCompact = b.join('')
  const sameLength = a.length === b.length
  const both = a.length > 1 && b.length > 1
  const surnameA = a.slice(1).join(' ')
  const surnameB = b.slice(1).join(' ')
  const initialFits = (initial: string, name: string) => initial.length === 1 && name.startsWith(initial)
  const surnamesCompatible = !both || surnameA === surnameB || initialFits(surnameA, surnameB) || initialFits(surnameB, surnameA) || isPrefixName(surnameA, surnameB)

  let best: { reason: MatchReason; score: number } | null = null
  const consider = (reason: MatchReason, score: number) => { if (!best || score > best.score) best = { reason, score } }

  if (both && firstNamesMatch(aFirst, bFirst) && (initialFits(surnameA, surnameB) || initialFits(surnameB, surnameA))) consider('initial', 0.95)
  if (both && initialFits(aFirst, bFirst) && surnameA === surnameB) consider('initial', 0.9)
  if (surnamesCompatible) {
    const penalty = sameLength ? 0 : 0.05
    if (!sameLength && aFirst === bFirst) consider('first-name', 0.85)
    if (areNicknames(aFirst, bFirst)) consider('nickname', 0.8 - penalty)
    if (isPrefixName(aFirst, bFirst)) consider('prefix', 0.8 - penalty)
  }
  const shorter = Math.min(aCompact.length, bCompact.length)
  const distance = editDistance(aCompact, bCompact)
  if (shorter >= 4 && distance <= (shorter >= 7 ? 2 : 1)) consider('typo', 0.7 - 0.05 * distance)
  return best
}

export function matchListName(name: string, players: readonly RosterName[]): ListMatch {
  const normalized = normalizePlayerName(name)
  if (!normalized) return { kind: 'unknown' }
  const compact = normalized.replace(/ /g, '')
  const same = players.filter((player) => normalizePlayerName(player.name).replace(/ /g, '') === compact)
  if (same.length === 1) return { kind: 'exact', playerId: same[0]!.id }
  if (same.length > 1) return { kind: 'similar', candidates: same.map(({ id }) => ({ playerId: id, reason: 'same-name', score: 1 })) }
  const candidates = players
    .map((player) => ({ player, match: similarity(normalized, normalizePlayerName(player.name)) }))
    .filter((item): item is { player: RosterName; match: { reason: MatchReason; score: number } } => item.match !== null)
    .sort((x, y) => y.match.score - x.match.score)
    .slice(0, maxCandidates)
    .map(({ player, match }) => ({ playerId: player.id, ...match }))
  return candidates.length ? { kind: 'similar', candidates } : { kind: 'unknown' }
}

const goalkeeperNote = /\b(?:arquero|arco|portero|golero|al arco)\b/

const defaultDecision = (entry: ListEntry, match: ListMatch): ListDecision => {
  if (entry.duplicateOf || entry.section !== 'main') return { kind: 'ignore' }
  if (entry.plusOneOf) return { kind: 'guest', name: entry.name }
  if (match.kind === 'exact') return { kind: 'player', playerId: match.playerId }
  if (match.kind === 'similar') return { kind: 'pending' }
  return { kind: 'create', name: entry.name, rating: '', position: goalkeeperNote.test(normalizePlayerName(entry.note ?? '')) ? 'PO' : '' }
}

/** Rows in list order with their default decision. `players` should be the active roster only. */
export function buildReview(parsed: ParsedList, players: readonly RosterName[]): ReviewRow[] {
  return parsed.entries.map((entry) => {
    const match: ListMatch = entry.plusOneOf ? { kind: 'unknown' } : matchListName(entry.name, players)
    return { entry, match, decision: defaultDecision(entry, match) }
  })
}

export type ReviewProblemKind = 'pending' | 'player-twice' | 'name-empty' | 'name-exists' | 'name-repeated' | 'rating-invalid'
export type ReviewProblem = { key: string; kind: ReviewProblemKind }
export type ReviewSummary = { matched: number; toConfirm: number; create: number; guests: number; ignored: number; problems: ReviewProblem[]; ready: boolean }

/** A blank override means "use the shared starting rating". */
export const parseRatingOverride = (draft: string, scale: number): number | null | 'invalid' => {
  if (!draft.trim()) return null
  const value = Number(draft.replace(',', '.'))
  return Number.isFinite(value) && value >= 0 && value <= scale ? value : 'invalid'
}

export function summarizeReview(rows: readonly ReviewRow[], players: readonly RosterName[], scale = 100): ReviewSummary {
  const summary: ReviewSummary = { matched: 0, toConfirm: 0, create: 0, guests: 0, ignored: 0, problems: [], ready: false }
  const existing = new Set(players.map(({ name }) => normalizePlayerName(name)))
  const createNames = new Map<string, number>()
  for (const { decision } of rows) if (decision.kind === 'create') {
    const name = normalizePlayerName(decision.name)
    createNames.set(name, (createNames.get(name) ?? 0) + 1)
  }
  const seenPlayers = new Set<string>()
  for (const { entry, decision } of rows) {
    const problem = (kind: ReviewProblemKind) => summary.problems.push({ key: entry.key, kind })
    if (decision.kind === 'player') {
      summary.matched++
      if (seenPlayers.has(decision.playerId)) problem('player-twice')
      seenPlayers.add(decision.playerId)
    } else if (decision.kind === 'pending') {
      summary.toConfirm++
      problem('pending')
    } else if (decision.kind === 'create') {
      summary.create++
      const name = normalizePlayerName(decision.name)
      if (!name || decision.name.trim().length > listNameMaxLength) problem('name-empty')
      else if (existing.has(name)) problem('name-exists')
      else if ((createNames.get(name) ?? 0) > 1) problem('name-repeated')
      else if (parseRatingOverride(decision.rating, scale) === 'invalid') problem('rating-invalid')
    } else if (decision.kind === 'guest') summary.guests++
    else summary.ignored++
  }
  summary.ready = summary.problems.length === 0 && summary.matched + summary.create + summary.guests > 0
  return summary
}

export type ApplyPlan = {
  playerIds: string[]
  creates: { key: string; name: string; rating: string; position: Position | '' }[]
  guests: { key: string; name: string }[]
}

export function buildApplyPlan(rows: readonly ReviewRow[]): ApplyPlan {
  const plan: ApplyPlan = { playerIds: [], creates: [], guests: [] }
  for (const { entry, decision } of rows) {
    if (decision.kind === 'player') plan.playerIds.push(decision.playerId)
    else if (decision.kind === 'create') plan.creates.push({ key: entry.key, name: decision.name.trim(), rating: decision.rating.trim(), position: decision.position })
    else if (decision.kind === 'guest') plan.guests.push({ key: entry.key, name: decision.name.trim() })
  }
  return plan
}

/** The call-up after applying a list: replacing drops everyone not listed except `keep` (players with a fixed team). */
export function nextCallupSelection({ current, keep, listed, replace }: {
  current: ReadonlySet<string>
  keep: ReadonlySet<string>
  listed: readonly string[]
  replace: boolean
}): Set<string> {
  const next = new Set(replace ? [...current].filter((id) => keep.has(id)) : current)
  for (const id of listed) next.add(id)
  return next
}
