import { inferRatingScale } from './elo'
import { certaintyLevel } from './initialRating'
import { operationalRating, positionLine, positions, type Player, type Position, type PositionLine } from './types'

export type SquadPositionFilter = 'all' | 'none' | Position | `line:${PositionLine}`
export type SquadCertaintyFilter = 'all' | 'high' | 'mid' | 'low' | 'unknown'
export type SquadTrendFilter = 'all' | 'up' | 'down' | 'flat'
export type SquadSort = 'rating' | 'name' | 'position' | 'trend'

export type SquadFilters = {
  query: string
  position: SquadPositionFilter
  certainty: SquadCertaintyFilter
  trend: SquadTrendFilter
  /** Raw input values: empty or non-numeric bounds are ignored. */
  minRating: string
  maxRating: string
  sort: SquadSort
}

export const defaultSquadFilters: SquadFilters = {
  query: '', position: 'all', certainty: 'all', trend: 'all', minRating: '', maxRating: '', sort: 'rating',
}

/** True when any filter narrows the list; sorting alone does not count. */
export const isFiltering = (filters: SquadFilters) =>
  (Object.keys(defaultSquadFilters) as (keyof SquadFilters)[])
    .some((key) => key !== 'sort' && filters[key].trim() !== defaultSquadFilters[key])

const normalize = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es-AR').trim()

const parseBound = (value: string) => {
  const number = Number(value.replace(',', '.'))
  return value.trim() === '' || !Number.isFinite(number) ? undefined : number
}

const playerPositions = (player: Player) =>
  [player.preferredPosition, player.secondaryPosition].filter((position): position is Position => position !== undefined)

const matchesPosition = (player: Player, filter: SquadPositionFilter) => {
  if (filter === 'all') return true
  const roles = playerPositions(player)
  if (filter === 'none') return roles.length === 0
  if (filter.startsWith('line:')) return roles.some((position) => `line:${positionLine[position]}` === filter)
  return roles.includes(filter as Position)
}

const trendOf = (offset: number | undefined): Exclude<SquadTrendFilter, 'all'> =>
  !offset ? 'flat' : offset > 0 ? 'up' : 'down'

const positionRank = (player: Player) =>
  player.preferredPosition ? positions.indexOf(player.preferredPosition) : positions.length

export function filterSquad(players: readonly Player[], filters: SquadFilters, latestOffsets: ReadonlyMap<string, number>) {
  const scale = inferRatingScale(players)
  const query = normalize(filters.query)
  const min = parseBound(filters.minRating)
  const max = parseBound(filters.maxRating)

  const byRating = (a: Player, b: Player) => operationalRating(b) - operationalRating(a)
  const byName = (a: Player, b: Player) => a.name.localeCompare(b.name, 'es-AR')
  const primary: Record<SquadSort, (a: Player, b: Player) => number> = {
    rating: byRating,
    name: byName,
    position: (a, b) => positionRank(a) - positionRank(b) || byRating(a, b),
    trend: (a, b) => (latestOffsets.get(b.id) ?? 0) - (latestOffsets.get(a.id) ?? 0) || byRating(a, b),
  }

  return players
    .filter((player) => {
      const rating = operationalRating(player)
      const certainty = player.ratingSd === undefined ? 'unknown' : certaintyLevel(player.ratingSd, scale)
      return (!query || normalize(player.name).includes(query))
        && matchesPosition(player, filters.position)
        && (filters.certainty === 'all' || filters.certainty === certainty)
        && (filters.trend === 'all' || filters.trend === trendOf(latestOffsets.get(player.id)))
        && (min === undefined || rating >= min)
        && (max === undefined || rating <= max)
    })
    .sort((a, b) => primary[filters.sort](a, b) || byName(a, b))
}
