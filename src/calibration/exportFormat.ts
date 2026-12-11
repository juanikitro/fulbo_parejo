// Input format of the offline calibration harness. It is also the format a user
// exports from the database (see docs/bayesian-ratings.md). Never imported by app code.

export type Outcome = 'team_one' | 'team_two' | 'draw'

export interface ExportPlayer {
  id: string
  seed: number
  /** Uncertainty of the seed; null means the default (10% of the scale). */
  priorSd: number | null
  /** First base rating of the player (initial base of the replay). */
  base: number
}

export interface TeamMember {
  id: string
  /** Performance vote in -2..2 (null in the file means 0). */
  performance: number
}

export interface MatchEvent {
  kind: 'match'
  order: number
  teamOne: TeamMember[]
  teamTwo: TeamMember[]
  outcome: Outcome
  /** Absolute goal difference; null when unknown. */
  goalDifference: number | null
  /** Temporary guests per team (default 0); they count in the team size. */
  guestsTeamOne?: number
  guestsTeamTwo?: number
}

export interface AssessmentEvent {
  kind: 'assessment'
  order: number
  playerId: string
  rating: number
}

export interface BaseEvent {
  kind: 'base'
  order: number
  playerId: string
  before: number
  after: number
}

export interface ResetEvent {
  kind: 'reset'
  order: number
  playerId: string
}

export type TimelineEvent = MatchEvent | AssessmentEvent | BaseEvent | ResetEvent

export interface ExpectedPlayer {
  id: string
  mean: number
  sd: number
}

export interface ExportData {
  scale: number
  players: ExportPlayer[]
  timeline: TimelineEvent[]
  expected?: { players: ExpectedPlayer[] }
}

export class ExportFormatError extends Error {
  constructor(path: string, message: string) {
    super(`Invalid export at ${path}: ${message}`)
    this.name = 'ExportFormatError'
  }
}

type Json = Record<string, unknown>

function obj(value: unknown, path: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ExportFormatError(path, 'expected an object')
  }
  return value as Json
}

function arr(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new ExportFormatError(path, 'expected an array')
  return value
}

function num(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ExportFormatError(path, `expected a finite number, got ${JSON.stringify(value)}`)
  }
  return value
}

function str(value: unknown, path: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new ExportFormatError(path, `expected a non-empty string, got ${JSON.stringify(value)}`)
  }
  return value
}

function team(value: unknown, path: string, known: Set<string>): TeamMember[] {
  const members = arr(value, path)
  if (members.length === 0) throw new ExportFormatError(path, 'a team needs at least one player')
  return members.map((raw, i) => {
    const m = obj(raw, `${path}[${i}]`)
    const id = str(m.id, `${path}[${i}].id`)
    if (!known.has(id)) throw new ExportFormatError(`${path}[${i}].id`, `unknown player ${id}`)
    const performance = m.performance == null ? 0 : num(m.performance, `${path}[${i}].performance`)
    if (performance < -2 || performance > 2) {
      throw new ExportFormatError(`${path}[${i}].performance`, `expected a value between -2 and 2, got ${performance}`)
    }
    return { id, performance }
  })
}

/** Validates an untrusted JSON value and returns it normalised and sorted by `order`. */
export function parseExport(input: unknown): ExportData {
  const root = obj(input, '$')
  const scale = num(root.scale, '$.scale')
  if (scale <= 0) throw new ExportFormatError('$.scale', `expected a positive number, got ${scale}`)

  const known = new Set<string>()
  const players = arr(root.players, '$.players').map((raw, i): ExportPlayer => {
    const p = obj(raw, `$.players[${i}]`)
    const id = str(p.id, `$.players[${i}].id`)
    if (known.has(id)) throw new ExportFormatError(`$.players[${i}].id`, `duplicate player ${id}`)
    known.add(id)
    const priorSd = p.priorSd == null ? null : num(p.priorSd, `$.players[${i}].priorSd`)
    if (priorSd !== null && priorSd <= 0) {
      throw new ExportFormatError(`$.players[${i}].priorSd`, `expected a positive number or null, got ${priorSd}`)
    }
    return { id, seed: num(p.seed, `$.players[${i}].seed`), priorSd, base: num(p.base, `$.players[${i}].base`) }
  })
  if (players.length === 0) throw new ExportFormatError('$.players', 'at least one player is required')

  const timeline = arr(root.timeline, '$.timeline').map((raw, i): TimelineEvent => {
    const path = `$.timeline[${i}]`
    const e = obj(raw, path)
    const order = num(e.order, `${path}.order`)
    const playerId = (): string => {
      const id = str(e.playerId, `${path}.playerId`)
      if (!known.has(id)) throw new ExportFormatError(`${path}.playerId`, `unknown player ${id}`)
      return id
    }
    switch (e.kind) {
      case 'match': {
        const teamOne = team(e.teamOne, `${path}.teamOne`, known)
        const teamTwo = team(e.teamTwo, `${path}.teamTwo`, known)
        const ids = [...teamOne, ...teamTwo].map((m) => m.id)
        if (new Set(ids).size !== ids.length) throw new ExportFormatError(path, 'a player appears twice in the same match')
        if (e.outcome !== 'team_one' && e.outcome !== 'team_two' && e.outcome !== 'draw') {
          throw new ExportFormatError(`${path}.outcome`, `expected team_one, team_two or draw, got ${JSON.stringify(e.outcome)}`)
        }
        const goalDifference = e.goalDifference == null ? null : num(e.goalDifference, `${path}.goalDifference`)
        if (goalDifference !== null && goalDifference < 0) {
          throw new ExportFormatError(`${path}.goalDifference`, `expected a non-negative absolute difference, got ${goalDifference}`)
        }
        const guest = (key: string): number => {
          const v = e[key] == null ? 0 : num(e[key], `${path}.${key}`)
          if (!Number.isInteger(v) || v < 0) throw new ExportFormatError(`${path}.${key}`, `expected a non-negative integer, got ${v}`)
          return v
        }
        return { kind: 'match', order, teamOne, teamTwo, outcome: e.outcome, goalDifference, guestsTeamOne: guest('guestsTeamOne'), guestsTeamTwo: guest('guestsTeamTwo') }
      }
      case 'assessment':
        return { kind: 'assessment', order, playerId: playerId(), rating: num(e.rating, `${path}.rating`) }
      case 'base':
        return {
          kind: 'base',
          order,
          playerId: playerId(),
          before: num(e.before, `${path}.before`),
          after: num(e.after, `${path}.after`),
        }
      case 'reset':
        return { kind: 'reset', order, playerId: playerId() }
      default:
        throw new ExportFormatError(`${path}.kind`, `expected match, assessment, base or reset, got ${JSON.stringify(e.kind)}`)
    }
  })
  // Stable sort keeps the exported order for ties.
  const sorted = timeline.map((e, i) => ({ e, i })).sort((a, b) => a.e.order - b.e.order || a.i - b.i).map((x) => x.e)

  const data: ExportData = { scale, players, timeline: sorted }
  if (root.expected != null) {
    const expected = obj(root.expected, '$.expected')
    data.expected = {
      players: arr(expected.players, '$.expected.players').map((raw, i) => {
        const p = obj(raw, `$.expected.players[${i}]`)
        const id = str(p.id, `$.expected.players[${i}].id`)
        if (!known.has(id)) throw new ExportFormatError(`$.expected.players[${i}].id`, `unknown player ${id}`)
        return { id, mean: num(p.mean, `$.expected.players[${i}].mean`), sd: num(p.sd, `$.expected.players[${i}].sd`) }
      }),
    }
  }
  return data
}
