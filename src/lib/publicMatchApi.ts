import { positions, type Position } from '../domain/types'
import type { Favourite, FavouriteEdge, MatchDetails, MatchVerdict, PublicLineup, PublicMatch, PublicPlayer, PublicReading, PublicTeam } from '../domain/publicMatch'
import { supabase } from './supabase'

// Create, revoke and read public match links. With Supabase the data goes through the
// fulbo_parejo RPCs (see supabase/migrations/20261212130000_public_matches.sql); without it the
// demo keeps the links in this browser so the whole flow can be tried locally.
type RpcClient = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> }
type LinkStorage = Pick<Storage, 'getItem' | 'setItem'>
export type CreatedLink = { token: string; expiresAt: string }

const demoKey = 'fulbo-parejo:demo-public-matches'
const verdicts: readonly MatchVerdict[] = ['calcado', 'parejo', 'picante']
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max

function decodePlayer(value: unknown): PublicPlayer | null {
  if (!isObject(value) || !isText(value.name, 60) || !isText(value.icon, 16)
      || typeof value.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.color)
      || !(value.position === null || positions.includes(value.position as Position))
      || typeof value.secondary !== 'boolean' || typeof value.guest !== 'boolean') return null
  return { name: value.name, icon: value.icon, color: value.color, position: value.position as Position | null, secondary: value.secondary, guest: value.guest }
}

function decodeTeam(value: unknown): PublicTeam | null {
  if (!isObject(value) || !isText(value.name, 30) || !Array.isArray(value.players) || !value.players.length) return null
  const players = value.players.map(decodePlayer)
  return players.every((player): player is PublicPlayer => player !== null) ? { name: value.name, players } : null
}

const edges: readonly FavouriteEdge[] = ['leve', 'claro', 'amplio']
// Absent (older links) stays absent; anything but null or exactly { team: 0 | 1, edge } is invalid.
const decodeFavourite = (value: unknown): Favourite | null | undefined => value === null ? null
  : isObject(value) && Object.keys(value).length === 2 && (value.team === 0 || value.team === 1) && edges.includes(value.edge as FavouriteEdge)
    ? { team: value.team, edge: value.edge as FavouriteEdge } : undefined

const decodePair = (value: unknown) => value === null ? null
  : Array.isArray(value) && value.length === 2 && value.every((name) => isText(name, 60)) ? [value[0], value[1]] as [string, string] : undefined

/** Strict decoder: anything unexpected from the network renders as "link unavailable". */
export function decodePublicMatch(value: unknown): PublicMatch | null {
  if (!isObject(value) || !isObject(value.lineup) || !isObject(value.reading)) return null
  const { lineup, reading } = value
  const teams = Array.isArray(lineup.teams) && lineup.teams.length === 2 ? lineup.teams.map(decodeTeam) : []
  const unassigned = lineup.unassigned === null ? null : decodePlayer(lineup.unassigned)
  const pairs = Array.isArray(reading.partnerships) && reading.partnerships.length === 2 ? reading.partnerships.map(decodePair) : []
  if (teams.length !== 2 || !teams[0] || !teams[1] || (lineup.unassigned !== null && !unassigned)
      || !verdicts.includes(reading.verdict as MatchVerdict) || pairs.length !== 2 || pairs.includes(undefined)) return null
  const favourite = 'favourite' in reading ? decodeFavourite(reading.favourite) : undefined
  if ('favourite' in reading && favourite === undefined) return null
  const optional = (field: unknown, pattern: RegExp) => typeof field === 'string' && pattern.test(field) ? field : null
  return {
    venue: typeof value.venue === 'string' && isText(value.venue, 60) ? value.venue : null,
    kickoffDate: optional(value.kickoffDate, /^\d{4}-\d{2}-\d{2}$/),
    kickoffTime: optional(value.kickoffTime, /^\d{2}:\d{2}$/),
    lineup: { teams: [teams[0], teams[1]], unassigned } satisfies PublicLineup,
    reading: { verdict: reading.verdict as MatchVerdict, partnerships: [pairs[0] ?? null, pairs[1] ?? null], ...(favourite !== undefined ? { favourite } : {}) } satisfies PublicReading,
    expiresAt: typeof value.expiresAt === 'string' ? value.expiresAt : '',
  }
}

const createErrors: Record<string, string> = {
  '42501': 'Sólo el Propietario y el Cuerpo técnico pueden compartir el partido.',
  '54000': 'Llegaste al límite de links por hoy. Probá mañana o reutilizá uno que ya creaste.',
  '22023': 'Revisá la cancha y la fecha: la fecha tiene que ser de los próximos dos meses.',
}

const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')

function browserStorage(): LinkStorage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

export function createPublicMatchApi(client: RpcClient | null, storage: LinkStorage | null = browserStorage()) {
  const readDemo = (): Record<string, PublicMatch & { revoked?: boolean }> => {
    try { return JSON.parse(storage?.getItem(demoKey) ?? '{}') as Record<string, PublicMatch & { revoked?: boolean }> } catch { return {} }
  }
  const writeDemo = (links: Record<string, PublicMatch & { revoked?: boolean }>) => {
    try { storage?.setItem(demoKey, JSON.stringify(links)) } catch { /* The demo link then lasts for this page only. */ }
  }

  return {
    async create(rosterId: string, details: MatchDetails, lineup: PublicLineup, reading: PublicReading): Promise<CreatedLink> {
      const venue = details.venue.trim() || null
      const kickoffDate = details.date || null
      const kickoffTime = details.time || null
      if (!client) {
        const token = randomToken()
        const expiresAt = new Date(Date.now() + 14 * 86_400_000).toISOString()
        writeDemo({ ...readDemo(), [token]: { venue, kickoffDate, kickoffTime, lineup, reading, expiresAt } })
        return { token, expiresAt }
      }
      const { data, error } = await client.rpc('create_public_match', {
        p_roster_id: rosterId, p_venue: venue, p_kickoff_date: kickoffDate, p_kickoff_time: kickoffTime, p_lineup: lineup, p_reading: reading,
      })
      if (error) throw new Error(createErrors[error.code ?? ''] ?? 'No se pudo crear el link del partido. Probá de nuevo.')
      const row = Array.isArray(data) ? data[0] : data
      if (!isObject(row) || typeof row.token !== 'string' || !/^[0-9a-f]{32}$/.test(row.token)) throw new Error('No se pudo crear el link del partido. Probá de nuevo.')
      return { token: row.token, expiresAt: String(row.expires_at ?? '') }
    },

    async revoke(token: string): Promise<boolean> {
      if (!client) {
        const links = readDemo()
        if (!links[token]) return false
        writeDemo({ ...links, [token]: { ...links[token], revoked: true } })
        return true
      }
      const { data, error } = await client.rpc('revoke_public_match', { p_token: token })
      if (error) throw new Error('No se pudo desactivar el link. Probá de nuevo.')
      return data === true
    },

    async load(token: string): Promise<PublicMatch | null> {
      if (!client) {
        const link = readDemo()[token]
        return link && !link.revoked && Date.parse(link.expiresAt) > Date.now() ? decodePublicMatch(link) : null
      }
      const { data, error } = await client.rpc('get_public_match', { p_token: token })
      if (error) throw new Error('No pudimos cargar el partido. Revisá tu conexión y probá de nuevo.')
      return data === null ? null : decodePublicMatch(data)
    },
  }
}

export const publicMatchApi = createPublicMatchApi(supabase as RpcClient | null)
