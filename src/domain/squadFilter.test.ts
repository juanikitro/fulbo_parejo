import { describe, expect, it } from 'vitest'
import { defaultSquadFilters, filterSquad, isFiltering, type SquadFilters } from './squadFilter'
import type { Player } from './types'

const player = (overrides: Partial<Player> & Pick<Player, 'id' | 'name'>): Player => ({
  baseRating: 7, learnedRating: 7, eloSeed: 7, icon: '⚽', color: '#000000', ...overrides,
})

const roster: Player[] = [
  player({ id: 'ana', name: 'Ana Núñez', learnedRating: 8, preferredPosition: 'PO', ratingSd: 0.2 }),
  player({ id: 'bea', name: 'Bea', learnedRating: 6, preferredPosition: 'DFC', secondaryPosition: 'MC', ratingSd: 0.6 }),
  player({ id: 'caro', name: 'Caro', learnedRating: 9, preferredPosition: 'DC', ratingSd: 1.2 }),
  player({ id: 'dani', name: 'Dani', learnedRating: 5 }),
]
const offsets = new Map([['ana', 0.4], ['bea', -0.3]])
const run = (filters: Partial<SquadFilters>) =>
  filterSquad(roster, { ...defaultSquadFilters, ...filters }, offsets).map(({ id }) => id)

describe('filterSquad', () => {
  it('keeps every player sorted by rating when no filter is set', () => {
    expect(run({})).toEqual(['caro', 'ana', 'bea', 'dani'])
    expect(isFiltering(defaultSquadFilters)).toBe(false)
  })

  it('searches by name ignoring case and accents', () => {
    expect(run({ query: 'nunez' })).toEqual(['ana'])
    expect(run({ query: '  CARO ' })).toEqual(['caro'])
  })

  it('filters by exact position on either the preferred or the secondary role', () => {
    expect(run({ position: 'MC' })).toEqual(['bea'])
    expect(run({ position: 'PO' })).toEqual(['ana'])
  })

  it('filters by line and by players without a position', () => {
    expect(run({ position: 'line:midfield' })).toEqual(['bea'])
    expect(run({ position: 'line:attack' })).toEqual(['caro'])
    expect(run({ position: 'none' })).toEqual(['dani'])
  })

  it('filters by certainty level, treating a missing deviation as unknown', () => {
    expect(run({ certainty: 'high' })).toEqual(['ana'])
    expect(run({ certainty: 'mid' })).toEqual(['bea'])
    expect(run({ certainty: 'low' })).toEqual(['caro'])
    expect(run({ certainty: 'unknown' })).toEqual(['dani'])
  })

  it('filters by the latest rating change', () => {
    expect(run({ trend: 'up' })).toEqual(['ana'])
    expect(run({ trend: 'down' })).toEqual(['bea'])
    expect(run({ trend: 'flat' })).toEqual(['caro', 'dani'])
  })

  it('filters by an inclusive rating range and ignores empty bounds', () => {
    expect(run({ minRating: '6', maxRating: '8' })).toEqual(['ana', 'bea'])
    expect(run({ minRating: '8.5' })).toEqual(['caro'])
    expect(run({ maxRating: 'abc' })).toHaveLength(4)
  })

  it('combines filters and sorts by name, position or latest change', () => {
    expect(run({ position: 'line:defence', minRating: '6' })).toEqual(['bea'])
    expect(run({ sort: 'name' })).toEqual(['ana', 'bea', 'caro', 'dani'])
    expect(run({ sort: 'position' })).toEqual(['ana', 'bea', 'caro', 'dani'])
    expect(run({ sort: 'trend' })).toEqual(['ana', 'caro', 'dani', 'bea'])
    expect(isFiltering({ ...defaultSquadFilters, sort: 'name' })).toBe(false)
    expect(isFiltering({ ...defaultSquadFilters, trend: 'up' })).toBe(true)
  })
})
