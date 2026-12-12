import type { ChemistryMatch } from '../domain/chemistry'
import type { Player, Position, Team } from '../domain/types'
import { toGuestMatchPayload, type GuestMatchProposal } from '../domain/matchGuests'
import type { PerformanceRating, RecordedResult } from '../domain/elo'
import type { HistoricalSubstitution } from '../domain/historySubstitutions'
import type { ProposalPlayer } from '../domain/matchProposalContract'
import type { RosterAccessEntry, RosterRole } from './rosterAccess'
import { ACCOUNT_DELETION_WORD, toAccountDeletionPreview, type AccountDeletionPreviewEntry, type AccountDeletionPreviewRow } from './accountDeletion'
import { parseMyPlayerCard, type MyPlayerCard, type MyPlayerSummary, type PlayerAccountStatus } from './playerLink'
import { createDemoRepository } from './demoRepository'
import type { ImportJournal, ImportPlayerRow } from './guestImport'
import { supabase } from './supabase'

type LocalRepository = ReturnType<typeof createDemoRepository>
// Without Supabase settings the app runs on a local demo roster instead of requiring a login.
const devDemo = supabase ? null : createDemoRepository()
// Every function below asks this local backend first. With Supabase configured it is only set
// in guest mode (see lib/guestMode), so a visitor without an account never reaches the server.
let demo: LocalRepository | null = devDemo

/** Switches guest mode's local roster on (repository) or off (null). The dev demo cannot be replaced. */
export function setGuestRepository(repository: LocalRepository | null) {
  if (!devDemo) demo = repository
}

export const usingGuestRepository = () => demo !== null && demo !== devDemo

type PlayerRow = {
  id: string
  name: string
  base_rating: number | string
  learned_rating: number | string
  elo_seed: number | string
  prior_sd?: number | string | null
  rating_sd?: number | string | null
  preferred_position: Position | null
  secondary_position: Position | null
  icon: string
  color: string
  archived_at: string | null
}

export type HistoryEntry = {
  id: string
  createdAt: string
  outcome: 'team_one' | 'team_two' | 'draw'
  goalDifference: number | null
  unassignedPlayerId?: string | null
  playerOffsets: { playerId: string; playerName: string; offset: number; performanceRating: PerformanceRating; goals?: number | null; team?: 1 | 2; ordinal?: number; originalPlayerId?: string; ratingAfter?: number | null; ratingSdAfter?: number | null }[]
  /** Temporary guests of the match (never rated); always set by toHistoryEntries. */
  guests?: { name: string; team: 1 | 2 | null; goals: number | null }[]
}
export type PlayerMatchHistoryEntry = {
  id: string
  createdAt: string
  result: 'win' | 'loss' | 'draw'
  goalDifference: number | null
  offset: number
  performanceRating: PerformanceRating
  goals?: number | null
  ratingAfter: number | null
  ratingSdAfter: number | null
}
export type RosterSummary = { id: string; name: string; ownerId: string }
export type HistoryPage = { entries: HistoryEntry[]; hasMore: boolean }
type HistoryResult = { outcome: HistoryEntry['outcome']; goal_difference: number | null }
type HistoryParticipant = { player_id?: string; team?: 1 | 2; ordinal?: number; rating_offset: number | string; rating_after?: number | string | null; rating_sd_after?: number | string | null; performance_rating: PerformanceRating; goals?: number | null; players: { id: string; name: string } | { id: string; name: string }[] | null }
type HistoryRow = { id: string; created_at: string; unassigned_player_id?: string | null; match_results: HistoryResult | HistoryResult[] | null; match_participants: HistoryParticipant[] | null; match_guests?: { name: string; team: 1 | 2 | null; ordinal: number; goals: number | null }[] | null }
type ChemistryHistoryRow = { match_results: { outcome: ChemistryMatch['outcome'] } | { outcome: ChemistryMatch['outcome'] }[] | null; match_participants: { player_id: string; team: 1 | 2 }[] | null }
type PlayerHistoryRow = { match_id: string; team: 1 | 2; rating_offset: number | string; rating_after?: number | string | null; rating_sd_after?: number | string | null; performance_rating: PerformanceRating; goals?: number | null; matches: { created_at: string; match_results: HistoryResult | HistoryResult[] | null } | { created_at: string; match_results: HistoryResult | HistoryResult[] | null }[] | null }

const client = () => {
  if (!supabase) throw new Error('Falta configurar Supabase.')
  return supabase
}

const playerColumns = 'id,name,base_rating,learned_rating,elo_seed,prior_sd,rating_sd,preferred_position,secondary_position,icon,color,archived_at'

const optionalNumber = (value: number | string | null | undefined) => value === null || value === undefined ? undefined : Number(value)
const nullableNumber = (value: number | string | null | undefined) => value === null || value === undefined ? null : Number(value)

const fromRow = (row: PlayerRow): Player => ({
  id: row.id,
  name: row.name,
  baseRating: Number(row.base_rating),
  learnedRating: Number(row.learned_rating),
  eloSeed: Number(row.elo_seed),
  priorSd: optionalNumber(row.prior_sd),
  ratingSd: optionalNumber(row.rating_sd),
  preferredPosition: row.preferred_position ?? undefined,
  secondaryPosition: row.secondary_position ?? undefined,
  icon: row.icon,
  color: row.color,
  archived: Boolean(row.archived_at),
})

type RosterRow = { id: string; name: string; owner_id: string }
const rosterFields = 'id,name,owner_id'
const toRosterSummary = (roster: RosterRow): RosterSummary => ({ id: roster.id, name: roster.name, ownerId: roster.owner_id })

function validRosterName(name: string) {
  const value = name.trim()
  const length = Array.from(value).length
  if (length < 2 || length > 40) throw new Error('El nombre debe tener entre 2 y 40 caracteres.')
  return value
}

export async function findExistingRosterId(userId: string): Promise<string | null> {
  if (demo) return demo.findExistingRosterId(userId)
  const db = client()
  const existing = await db.from('rosters').select('id').eq('owner_id', userId).order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (existing.error) throw existing.error
  if (existing.data) return existing.data.id as string
  const membership = await db.from('roster_access').select('roster_id').eq('user_id', userId).order('created_at').limit(1).maybeSingle()
  if (membership.error) throw membership.error
  return membership.data?.roster_id as string | undefined ?? null
}

export async function createRoster(userId: string, name: string): Promise<RosterSummary> {
  if (demo) return demo.createRoster(userId, name)
  const value = validRosterName(name)
  const response = await client().from('rosters').insert({ owner_id: userId, name: value }).select(rosterFields).single()
  if (response.error) throw new Error('No se pudo crear el plantel. Revisá tus planteles antes de volver a intentar.')
  return toRosterSummary(response.data as RosterRow)
}

const IMPORT_FAILED = 'No se pudo guardar tu plantel de prueba en la cuenta. Tus jugadores siguen en este navegador: reintentá en un rato.'

// Guest import (lib/guestImport): plain table inserts the RLS already allows, with client ids and
// `on conflict (id) do nothing`, then a read-back. Retrying with the same journal is always safe.
export async function importGuestRoster(userId: string, journal: ImportJournal, rows: ImportPlayerRow[]) {
  if (demo) throw new Error('El plantel de prueba sólo se guarda con una sesión iniciada.')
  const db = client()
  const roster = await db.from('rosters').upsert({ id: journal.rosterId, owner_id: userId, name: validRosterName(journal.rosterName) }, { onConflict: 'id', ignoreDuplicates: true })
  if (roster.error) throw new Error(IMPORT_FAILED)
  if (rows.length) {
    const players = await db.from('players').upsert(rows.map((row) => ({ ...row, roster_id: journal.rosterId })), { onConflict: 'id', ignoreDuplicates: true })
    if (players.error) throw new Error(IMPORT_FAILED)
  }
  const saved = await db.from('rosters').select('id,owner_id').eq('id', journal.rosterId).maybeSingle()
  if (saved.error || (saved.data as { owner_id?: string } | null)?.owner_id !== userId) throw new Error(IMPORT_FAILED)
  if (!rows.length) return
  const kept = await db.from('players').select('id').eq('roster_id', journal.rosterId).in('id', rows.map(({ id }) => id))
  if (kept.error || (kept.data as unknown[]).length !== rows.length) throw new Error(IMPORT_FAILED)
}

export async function renameRoster(rosterId: string, userId: string, name: string): Promise<RosterSummary> {
  if (demo) return demo.renameRoster(rosterId, userId, name)
  const value = validRosterName(name)
  const response = await client().from('rosters').update({ name: value }).eq('id', rosterId).eq('owner_id', userId).select(rosterFields).single()
  if (response.error) throw new Error('No se pudo renombrar el plantel.')
  return toRosterSummary(response.data as RosterRow)
}

export async function loadAccessibleRosters(): Promise<RosterSummary[]> {
  if (demo) return demo.loadAccessibleRosters()
  const response = await client().from('rosters').select(rosterFields).order('created_at')
  if (response.error) throw response.error
  return (response.data as RosterRow[]).map(toRosterSummary)
}

export async function loadActiveRosterId(userId: string) {
  if (demo) return demo.loadActiveRosterId(userId)
  const response = await client().from('roster_preferences').select('active_roster_id').eq('user_id', userId).maybeSingle()
  if (response.error) throw response.error
  return response.data?.active_roster_id as string | null | undefined
}

export async function saveActiveRosterId(userId: string, rosterId: string) {
  if (demo) return demo.saveActiveRosterId(userId, rosterId)
  const response = await client().from('roster_preferences').upsert({ user_id: userId, active_roster_id: rosterId }, { onConflict: 'user_id' })
  if (response.error) throw response.error
}

export async function getRosterRole(rosterId: string): Promise<RosterRole | null> {
  if (demo) return demo.getRosterRole(rosterId)
  const response = await client().rpc('get_roster_role', { p_roster_id: rosterId })
  if (response.error) throw response.error
  return response.data === 'owner' || response.data === 'technical' || response.data === 'player' ? response.data : null
}

export async function loadProposalCatalog(rosterId: string): Promise<ProposalPlayer[]> {
  if (demo) return demo.loadProposalCatalog(rosterId)
  const response = await client().rpc('proposal_roster_catalog', { p_roster_id: rosterId })
  if (response.error) throw response.error
  return (response.data as (Omit<ProposalPlayer, 'preferredPosition'> & { preferred_position: Position | null })[])
    .map(({ id, name, icon, color, preferred_position }) => ({ id, name, icon, color, preferredPosition: preferred_position ?? undefined }))
}

export async function listRosterAccess(rosterId: string): Promise<RosterAccessEntry[]> {
  if (demo) return demo.listRosterAccess(rosterId)
  const response = await client().rpc('list_roster_access', { p_roster_id: rosterId })
  if (response.error) throw response.error
  return (response.data as { user_id: string; display_name: string; access_role: RosterRole }[])
    .map(({ user_id, display_name, access_role }) => ({ userId: user_id, displayName: display_name, role: access_role }))
}

export async function updateRosterAccessRole(rosterId: string, userId: string, role: Exclude<RosterRole, 'owner'>) {
  if (demo) return demo.updateRosterAccessRole(rosterId, userId, role)
  const response = await client().rpc('update_roster_access_role', { p_roster_id: rosterId, p_user_id: userId, p_role: role })
  if (response.error) throw response.error
}

export async function removeRosterAccess(rosterId: string, userId: string) {
  if (demo) return demo.removeRosterAccess(rosterId, userId)
  const response = await client().rpc('remove_roster_access', { p_roster_id: rosterId, p_user_id: userId })
  if (response.error) throw response.error
}

export async function transferRosterOwnership(rosterId: string, userId: string) {
  if (demo) return demo.transferRosterOwnership(rosterId, userId)
  const response = await client().rpc('transfer_roster_ownership', { p_roster_id: rosterId, p_new_owner_id: userId })
  if (response.error) throw response.error
}

export async function loadAccountDeletionPreview(): Promise<AccountDeletionPreviewEntry[]> {
  if (demo) return demo.loadAccountDeletionPreview()
  const response = await client().rpc('account_deletion_preview')
  if (response.error) throw response.error
  return toAccountDeletionPreview((response.data ?? []) as AccountDeletionPreviewRow[])
}

export async function deleteMyAccount() {
  if (demo) return demo.deleteMyAccount()
  const response = await client().rpc('delete_my_account', { p_confirmation: ACCOUNT_DELETION_WORD })
  if (response.error) throw response.error
}

export async function createRosterInvitation(rosterId: string, role: Exclude<RosterRole, 'owner'> = 'player') {
  if (demo) return demo.createRosterInvitation(rosterId, role)
  const response = await client().rpc('create_roster_invitation', { p_roster_id: rosterId, p_role: role })
  if (response.error) throw response.error
  const row = (response.data as Array<{ token: string; expires_at: string }>)[0]
  if (!row) throw new Error('No se pudo crear la invitación.')
  return row
}

export async function acceptRosterInvitation(token: string) {
  if (demo) return demo.acceptRosterInvitation(token)
  const response = await client().rpc('accept_roster_invitation', { p_token: token })
  if (response.error) throw response.error
  if (!response.data) throw new Error('No se pudo aceptar la invitación.')
  return response.data as string
}

// Cuenta vinculada (supabase/migrations/20261212120000_player_accounts.sql). All through RPCs:
// clients never read player_accounts, and a linked account reads only its own player.
export async function createPlayerLink(playerId: string) {
  if (demo) return demo.createPlayerLink(playerId)
  const response = await client().rpc('create_player_link', { p_player_id: playerId })
  if (response.error) throw response.error
  const row = (response.data as Array<{ token: string; expires_at: string }>)[0]
  if (!row) throw new Error('No se pudo crear el enlace de la ficha.')
  return row
}

export async function acceptPlayerLink(token: string): Promise<string> {
  if (demo) return demo.acceptPlayerLink(token)
  const response = await client().rpc('accept_player_link', { p_token: token })
  if (response.error) throw response.error
  if (!response.data) throw new Error('No se pudo vincular la ficha.')
  return response.data as string
}

export async function unlinkPlayerAccount(playerId: string) {
  if (demo) return demo.unlinkPlayerAccount(playerId)
  const response = await client().rpc('unlink_player_account', { p_player_id: playerId })
  if (response.error) throw response.error
}

export async function listPlayerAccounts(rosterId: string): Promise<PlayerAccountStatus[]> {
  if (demo) return demo.listPlayerAccounts(rosterId)
  const response = await client().rpc('list_player_accounts', { p_roster_id: rosterId })
  if (response.error) throw response.error
  return (response.data as { player_id: string; status: 'linked' | 'pending'; display_name: string | null; invite_expires_at: string | null }[])
    .map((row) => ({ playerId: row.player_id, status: row.status, displayName: row.display_name, inviteExpiresAt: row.invite_expires_at }))
}

export async function listMyPlayers(): Promise<MyPlayerSummary[]> {
  if (demo) return demo.listMyPlayers()
  const response = await client().rpc('list_my_players')
  if (response.error) throw response.error
  return (response.data as { player_id: string; roster_id: string; roster_name: string; player_name: string; icon: string; color: string }[])
    .map((row) => ({ playerId: row.player_id, rosterId: row.roster_id, rosterName: row.roster_name, playerName: row.player_name, icon: row.icon, color: row.color }))
}

export async function loadMyPlayerCard(playerId: string): Promise<MyPlayerCard> {
  if (demo) return demo.loadMyPlayerCard(playerId)
  const response = await client().rpc('get_my_player_card', { p_player_id: playerId })
  if (response.error) throw response.error
  return parseMyPlayerCard(response.data)
}

export async function loadPlayers(rosterId: string) {
  if (demo) return demo.loadPlayers(rosterId)
  const response = await client().from('players').select(playerColumns).eq('roster_id', rosterId).order('archived_at', { ascending: true, nullsFirst: true }).order('name')
  if (response.error) throw response.error
  return (response.data as PlayerRow[]).map(fromRow)
}

export async function createPlayer(rosterId: string, player: Omit<Player, 'id' | 'archived'>) {
  if (demo) return demo.createPlayer(rosterId, player)
  const response = await client().from('players').insert({
    roster_id: rosterId,
    name: player.name.trim(),
    base_rating: player.baseRating,
    learned_rating: player.learnedRating,
    elo_seed: player.eloSeed,
    prior_sd: player.priorSd ?? null,
    rating_sd: player.ratingSd ?? player.priorSd ?? null,
    preferred_position: player.preferredPosition ?? null,
    secondary_position: player.secondaryPosition ?? null,
    icon: player.icon,
    color: player.color,
  }).select(playerColumns).single()
  if (response.error) throw response.error
  return fromRow(response.data as PlayerRow)
}

type PlayerEdit = Pick<Player, 'name' | 'preferredPosition' | 'icon' | 'color'> & {
  baseRating: number | null
  secondaryPosition?: Position | null
}

export async function updatePlayer(playerId: string, player: PlayerEdit) {
  if (demo) return demo.updatePlayer(playerId, player)
  const response = await client().rpc('update_roster_player', {
    p_player_id: playerId,
    p_name: player.name.trim(),
    p_base_rating: player.baseRating,
    p_preferred_position: player.preferredPosition ?? null,
    p_icon: player.icon,
    p_color: player.color,
    ...(player.secondaryPosition === undefined ? {} : { p_secondary_position: player.secondaryPosition, p_set_secondary_position: true }),
  }).single()
  if (response.error) throw response.error
  return fromRow(response.data as PlayerRow)
}

// Applies the group's pairwise judgment as extra evidence; the server recomputes the roster and returns it.
export async function applyRatingAssessment(rosterId: string, ratings: ReadonlyMap<string, number>): Promise<Player[]> {
  if (demo) return demo.applyRatingAssessment(rosterId, ratings)
  const response = await client().rpc('apply_rating_assessment', {
    p_roster_id: rosterId,
    p_ratings: [...ratings].map(([player_id, rating]) => ({ player_id, rating })),
  })
  if (response.error) throw response.error
  return (response.data as PlayerRow[]).map(fromRow)
}

export async function resetPlayerLearning(playerId: string) {
  if (demo) return demo.resetPlayerLearning(playerId)
  const response = await client().rpc('reset_player_learning', { p_player_id: playerId }).single()
  if (response.error) throw response.error
  return fromRow(response.data as PlayerRow)
}

export async function setArchived(playerId: string, archived: boolean) {
  if (demo) return demo.setArchived(playerId, archived)
  const response = await client().from('players').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', playerId)
  if (response.error) throw response.error
}

export const toHistoryEntries = (rows: HistoryRow[]): HistoryEntry[] => rows.flatMap((match) => {
  const result = Array.isArray(match.match_results) ? match.match_results[0] : match.match_results
  const playerOffsets = (match.match_participants ?? []).flatMap((participant) => {
    const player = Array.isArray(participant.players) ? participant.players[0] : participant.players
    if (!player) return []
    return [{ playerId: player.id, playerName: player.name, offset: Number(participant.rating_offset), performanceRating: participant.performance_rating ?? 0,
      ...(participant.team ? { team: participant.team } : {}), ...(participant.ordinal !== undefined ? { ordinal: participant.ordinal } : {}),
      ...(participant.team && participant.ordinal !== undefined ? { originalPlayerId: player.id } : {}),
      ...(participant.rating_after !== undefined ? { ratingAfter: nullableNumber(participant.rating_after) } : {}),
      ...(participant.rating_sd_after !== undefined ? { ratingSdAfter: nullableNumber(participant.rating_sd_after) } : {}),
      ...optionalGoals(participant.goals) }]
  })
  const guests = [...(match.match_guests ?? [])]
    .sort((one, two) => (one.team ?? 3) - (two.team ?? 3) || one.ordinal - two.ordinal)
    .map(({ name, team, goals }) => ({ name, team, goals: goals ?? null }))
  return result ? [{ id: match.id, createdAt: match.created_at, outcome: result.outcome, goalDifference: result.goal_difference,
    ...(match.unassigned_player_id !== undefined ? { unassignedPlayerId: match.unassigned_player_id } : {}), playerOffsets, guests }] : []
})

export const toHistoryPage = (rows: HistoryRow[], pageSize: number): HistoryPage => {
  const entries = toHistoryEntries(rows)
  return { entries: entries.slice(0, pageSize), hasMore: entries.length > pageSize }
}

export const latestPlayerOffsets = (history: HistoryEntry[]) => {
  const offsets = new Map<string, number>()
  for (const entry of history) for (const player of entry.playerOffsets) {
    if (!offsets.has(player.playerId)) offsets.set(player.playerId, player.offset)
  }
  return offsets
}

export const toChemistryHistory = (rows: ChemistryHistoryRow[]): ChemistryMatch[] => rows.flatMap((match) => {
  const result = Array.isArray(match.match_results) ? match.match_results[0] : match.match_results
  if (!result) return []
  const teams: [string[], string[]] = [[], []]
  for (const participant of match.match_participants ?? []) teams[participant.team - 1].push(participant.player_id)
  return [{ outcome: result.outcome, teams }]
})

export const toPlayerMatchHistoryEntries = (rows: PlayerHistoryRow[]): PlayerMatchHistoryEntry[] => rows.flatMap((participant) => {
  const match = Array.isArray(participant.matches) ? participant.matches[0] : participant.matches
  const matchResult = match && (Array.isArray(match.match_results) ? match.match_results[0] : match.match_results)
  if (!match || !matchResult) return []
  const result: PlayerMatchHistoryEntry['result'] = matchResult.outcome === 'draw' ? 'draw' : (matchResult.outcome === 'team_one') === (participant.team === 1) ? 'win' : 'loss'
  return [{ id: participant.match_id, createdAt: match.created_at, result, goalDifference: matchResult.goal_difference, offset: Number(participant.rating_offset), performanceRating: participant.performance_rating ?? 0, ratingAfter: nullableNumber(participant.rating_after), ratingSdAfter: nullableNumber(participant.rating_sd_after), ...optionalGoals(participant.goals) }]
}).sort((one, two) => two.createdAt.localeCompare(one.createdAt) || two.id.localeCompare(one.id))

export async function loadHistory(rosterId: string, offset = 0, pageSize = 20): Promise<HistoryPage> {
  if (demo) return demo.loadHistory(rosterId, offset, pageSize)
  const response = await client().from('matches').select('id,created_at,unassigned_player_id,match_results(outcome,goal_difference),match_participants(team,ordinal,player_id,rating_offset,rating_after,rating_sd_after,performance_rating,goals,players(id,name)),match_guests(name,team,ordinal,goals)').eq('roster_id', rosterId).eq('status', 'completed').order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + pageSize)
  if (response.error) throw response.error
  return toHistoryPage(response.data as unknown as HistoryRow[], pageSize)
}

export async function loadLatestPlayerOffsets(rosterId: string) {
  if (demo) return demo.loadLatestPlayerOffsets(rosterId)
  const response = await client().from('matches').select('id,created_at,match_results(outcome,goal_difference),match_participants(rating_offset,performance_rating,players(id,name))').eq('roster_id', rosterId).eq('status', 'completed').order('created_at', { ascending: false }).order('id', { ascending: false })
  if (response.error) throw response.error
  return latestPlayerOffsets(toHistoryEntries(response.data as unknown as HistoryRow[]))
}

export async function loadChemistryHistory(rosterId: string) {
  if (demo) return demo.loadChemistryHistory(rosterId)
  const response = await client().from('matches').select('match_results(outcome),match_participants(player_id,team)').eq('roster_id', rosterId).eq('status', 'completed')
  if (response.error) throw response.error
  return toChemistryHistory(response.data as ChemistryHistoryRow[])
}

export async function loadPlayerMatchHistory(rosterId: string, playerId: string) {
  if (demo) return demo.loadPlayerMatchHistory(rosterId, playerId)
  const response = await client().from('match_participants').select('match_id,team,rating_offset,rating_after,rating_sd_after,performance_rating,goals,matches!inner(created_at,roster_id,status,match_results(outcome,goal_difference))').eq('player_id', playerId).eq('matches.roster_id', rosterId).eq('matches.status', 'completed')
  if (response.error) throw response.error
  return toPlayerMatchHistoryEntries(response.data as unknown as PlayerHistoryRow[])
}

const optionalGoals = (goals: number | null | undefined) => goals === undefined ? {} : { goals }
const participantRatings = (performanceRatings: ReadonlyMap<string, PerformanceRating>, goals?: ReadonlyMap<string, number | null>) =>
  [...performanceRatings].map(([player_id, performance_rating]) => ({ player_id, performance_rating, ...optionalGoals(goals?.get(player_id)) }))

export async function manageMatchHistory(matchId: string, action: 'edit' | 'delete', outcome?: HistoryEntry['outcome'], goalDifference?: number, performanceRatings?: ReadonlyMap<string, PerformanceRating>, goals?: ReadonlyMap<string, number | null>, substitutions?: readonly HistoricalSubstitution[]) {
  if (demo) return demo.manageMatchHistory()
  const response = action === 'edit'
    ? await client().rpc(substitutions?.length ? 'replace_match_history_players_with_performance' : 'manage_match_history_with_performance', {
      p_match_id: matchId,
      p_outcome: outcome ?? null,
      p_goal_difference: goalDifference ?? null,
      p_performance_ratings: participantRatings(performanceRatings ?? new Map(), goals),
      ...(substitutions?.length ? { p_substitutions: substitutions.map(({ outgoingPlayerId, incomingPlayerId, team, ordinal }) => ({ outgoing_player_id: outgoingPlayerId, incoming_player_id: incomingPlayerId, team, ordinal })) } : {}),
    })
    : await client().rpc('manage_match_history', {
    p_match_id: matchId,
    p_action: action,
    p_outcome: outcome ?? null,
    p_goal_difference: goalDifference ?? null,
  })
  if (response.error) throw response.error
}

export async function recordMatch(rosterId: string, teamOne: Team, teamTwo: Team, unassignedId: string | undefined, result: RecordedResult, goalDifference?: number, performanceRatings: ReadonlyMap<string, PerformanceRating> = new Map(), goals?: ReadonlyMap<string, number | null>) {
  if (demo) return demo.recordMatch()
  const response = await client().rpc('record_match', {
    p_roster_id: rosterId,
    p_team_one: teamOne.players.map((player) => player.id),
    p_team_two: teamTwo.players.map((player) => player.id),
    p_unassigned_player_id: unassignedId ?? null,
    p_outcome: result === 'teamOne' ? 'team_one' : result === 'teamTwo' ? 'team_two' : 'draw',
    p_goal_difference: goalDifference ?? null,
    p_performance_ratings: participantRatings(performanceRatings, goals),
  })
  if (response.error) throw response.error
  return response.data as string
}

export async function recordGuestMatch(rosterId: string, proposal: GuestMatchProposal, result: RecordedResult, goalDifference?: number, performanceRatings: ReadonlyMap<string, PerformanceRating> = new Map(), goals?: ReadonlyMap<string, number | null>) {
  if (demo) return demo.recordGuestMatch()
  const payload = toGuestMatchPayload(proposal, goals)
  const rosterRatings = new Map([...performanceRatings].filter(([playerId]) => payload.rosterIds.includes(playerId)))
  const response = await client().rpc('record_match_with_guests', {
    p_roster_id: rosterId,
    p_team_one: payload.teamOne,
    p_team_two: payload.teamTwo,
    p_unassigned_player_id: payload.unassignedPlayerId,
    p_outcome: result === 'teamOne' ? 'team_one' : result === 'teamTwo' ? 'team_two' : 'draw',
    p_goal_difference: goalDifference ?? null,
    p_performance_ratings: participantRatings(rosterRatings, goals),
    p_guests: payload.guests,
  })
  if (response.error) throw response.error
  return response.data as string
}
