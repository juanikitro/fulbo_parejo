// Renders the Web Push payload for an outbox notice. Strictly validates `data`: it comes from the database,
// but the sender treats it as untrusted input and throws on anything unexpected.

export type NotificationPayload = { title: string; body: string; url: string; tag: string; topic: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const RESULTS = ['win', 'loss', 'draw'] as const

function uuid(value: unknown, name: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error(`invalid ${name}`)
  return value
}

function rosterName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (name.length === 0 || name.length > 80) throw new Error('invalid roster_name')
  return name
}

function goalDifference(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 99) throw new Error('invalid goal_difference')
  return value
}

function matchResult(data: Record<string, unknown>): NotificationPayload {
  const matchId = uuid(data.match_id, 'match_id')
  uuid(data.player_id, 'player_id')
  const roster = rosterName(data.roster_name)
  const result = data.result as (typeof RESULTS)[number]
  if (!RESULTS.includes(result)) throw new Error('invalid result')
  const difference = goalDifference(data.goal_difference)
  const by = difference ? ` por ${difference} ${difference === 1 ? 'gol' : 'goles'}` : ''
  const lead = result === 'win' ? `Ganó tu equipo${by}.` : result === 'loss' ? `Perdió tu equipo${by}.` : 'Empate.'
  return {
    title: `Resultado cargado · ${roster}`,
    body: `${lead} Mirá cómo quedó tu ficha.`,
    url: '/#/mi-ficha',
    tag: `match-result-${matchId}`,
    topic: matchId.replaceAll('-', ''),
  }
}

export function renderNotification(kind: string, data: unknown): NotificationPayload {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid data')
  if (kind === 'match_result') return matchResult(data as Record<string, unknown>)
  throw new Error('unknown kind')
}
