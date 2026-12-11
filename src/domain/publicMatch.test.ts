import { describe, expect, it } from 'vitest'
import { buildPublicLineup, buildPublicReading, describePublicReading, formatMatchHeader, verdictFromGap, type PublicLineup } from './publicMatch'
import type { GuestMatchProposal } from './matchGuests'
import type { MatchProposal, Player, Position } from './types'

const player = (id: string, name: string, rating: number, preferredPosition?: Position): Player => ({
  id, name, baseRating: rating, learnedRating: rating, eloSeed: rating, preferredPosition, icon: '⚽', color: '#ff8800',
})
const team = (name: string, players: Player[]) => ({ name, players, operationalRating: players.reduce((sum, { learnedRating }) => sum + learnedRating, 0) })
const proposal = (gap = 0.4): MatchProposal => ({
  teamOne: team('Equipo Claro', [player('a', 'Zoe', 80, 'DC'), player('b', 'Ana', 40, 'PO'), player('c', 'Moni', 60, 'DFC')]),
  teamTwo: team('Equipo Oscuro', [player('d', 'Beto', 70, 'DFC'), player('e', 'Ceci', 55, 'DC'), player('f', 'Dani', 50, 'MC')]),
  balanceGap: gap, goalkeeperCompensation: 0, positionPenalty: 0,
})

describe('buildPublicLineup', () => {
  it('keeps only names, identity and assigned positions, ordered by line then name and never by rating', () => {
    const lineup = buildPublicLineup(proposal())
    expect(lineup.teams[0]).toEqual({ name: 'Equipo Claro', players: [
      { name: 'Ana', icon: '⚽', color: '#ff8800', position: 'PO', secondary: false, guest: false },
      { name: 'Moni', icon: '⚽', color: '#ff8800', position: 'DFC', secondary: false, guest: false },
      { name: 'Zoe', icon: '⚽', color: '#ff8800', position: 'DC', secondary: false, guest: false },
    ] })
    expect(lineup.teams[1].players.map(({ name }) => name)).toEqual(['Beto', 'Dani', 'Ceci'])
    expect(lineup.unassigned).toBeNull()
    for (const entry of lineup.teams.flatMap(({ players }) => players)) {
      expect(Object.keys(entry).sort()).toEqual(['color', 'guest', 'icon', 'name', 'position', 'secondary'])
    }
  })

  it('marks guests, keeps an unassigned guest and tolerates players without positions', () => {
    const guestProposal: GuestMatchProposal = {
      kind: 'guest-match',
      teamOne: { name: 'Equipo Claro', players: [{ kind: 'roster', id: 'a', name: 'Sol', icon: '🦁', color: '#123456' }] },
      teamTwo: { name: 'Equipo Oscuro', players: [{ kind: 'guest', id: 'guest:1', name: 'Teo', icon: '⭐', color: '#654321' }] },
      unassigned: { kind: 'guest', id: 'guest:2', name: 'Luz', icon: '⭐', color: '#654321' },
    }
    const lineup = buildPublicLineup(guestProposal)
    expect(lineup.teams[1].players[0]).toEqual({ name: 'Teo', icon: '⭐', color: '#654321', position: null, secondary: false, guest: true })
    expect(lineup.unassigned).toEqual({ name: 'Luz', icon: '⭐', color: '#654321', position: null, secondary: false, guest: true })
  })
})

describe('buildPublicReading', () => {
  it('turns the balance gap into a closed verdict, per player of the larger team', () => {
    expect(verdictFromGap(0, 5)).toBe('calcado')
    expect(verdictFromGap(3.5, 5)).toBe('calcado')
    expect(verdictFromGap(3.75, 5)).toBe('parejo')
    expect(verdictFromGap(12.4, 5)).toBe('parejo')
    expect(verdictFromGap(12.5, 5)).toBe('picante')
    expect(buildPublicReading(proposal(0.4), []).verdict).toBe('calcado')
  })

  it('names the teammates with the most proven positive chemistry, ignoring thin or rival pairs', () => {
    const pairs = [
      { playerIds: ['a', 'c'] as const, score: 0.6, matches: 5 },
      { playerIds: ['a', 'b'] as const, score: 0.9, matches: 2 },
      { playerIds: ['b', 'c'] as const, score: 0.8, matches: 6 },
      { playerIds: ['a', 'd'] as const, score: 1, matches: 9 },
      { playerIds: ['d', 'e'] as const, score: -0.4, matches: 7 },
    ]
    expect(buildPublicReading(proposal(), pairs).partnerships).toEqual([['Ana', 'Moni'], null])
  })

  it('reads a guest match as parejo, since mixed proposals carry no balance gap', () => {
    expect(buildPublicReading({ kind: 'guest-match', teamOne: { name: 'A', players: [] }, teamTwo: { name: 'B', players: [] } }, [])).toEqual({ verdict: 'parejo', partnerships: [null, null] })
  })
})

describe('formatMatchHeader', () => {
  it('reads like a fixture: venue, hour and weekday with date', () => {
    expect(formatMatchHeader({ venue: '  El Globito ', date: '2026-12-17', time: '21:00' })).toBe('El Globito · 21hs · Jueves 17/12')
    expect(formatMatchHeader({ venue: '', date: '', time: '20:30' })).toBe('20:30hs')
    expect(formatMatchHeader({ venue: 'Club', date: '2027-01-03', time: '' })).toBe('Club · Domingo 3/1')
    expect(formatMatchHeader({ venue: ' ', date: '', time: '' })).toBe('')
    expect(formatMatchHeader({ venue: '', date: 'not-a-date', time: '9' })).toBe('')
  })
})

describe('describePublicReading', () => {
  const lineup: PublicLineup = buildPublicLineup(proposal())

  it('sells the verdict without numbers and builds duels from positions only', () => {
    const copy = describePublicReading(lineup, { verdict: 'calcado', partnerships: [['Ana', 'Moni'], null] })
    expect(copy.headline).toBe('Partido calcado')
    expect(copy.duels.map(({ title, one, two }) => [title, one.name, two.name])).toEqual([
      ['Choque en el área', 'Zoe', 'Beto'],
      ['Choque en el área', 'Ceci', 'Moni'],
    ])
    expect(copy.teams[0].partnership).toBe('Dupla con historia: Ana y Moni ya se conocen de memoria.')
    expect(copy.teams[1].partnership).toBeNull()
    expect(copy.teams[0].trait).toBe('Arco asegurado')
    expect(copy.teams[1].trait).toBe('Dueños del medio')
    const texts = [copy.headline, copy.tagline, copy.forecast, ...copy.duels.flatMap(({ title, line }) => [title, line]),
      ...copy.teams.flatMap(({ trait, description, partnership }) => [trait, description, partnership ?? ''])]
    expect(texts.join(' ')).not.toMatch(/\d/)
  })

  it('calls identical shapes a tactical mirror for both teams', () => {
    const mirrored: PublicLineup = { teams: [
      { name: 'A', players: [{ name: 'X', icon: '⚽', color: '#000000', position: 'MC', secondary: false, guest: false }] },
      { name: 'B', players: [{ name: 'Y', icon: '⚽', color: '#000000', position: 'MD', secondary: false, guest: false }] },
    ], unassigned: null }
    expect(describePublicReading(mirrored, { verdict: 'parejo', partnerships: [null, null] }).teams.map(({ trait }) => trait)).toEqual(['Espejo táctico', 'Espejo táctico'])
  })

  it('falls back to balance when positions are unknown', () => {
    const bare: PublicLineup = { teams: [
      { name: 'A', players: [{ name: 'X', icon: '⚽', color: '#000000', position: null, secondary: false, guest: false }] },
      { name: 'B', players: [{ name: 'Y', icon: '⚽', color: '#000000', position: null, secondary: false, guest: true }] },
    ], unassigned: null }
    const copy = describePublicReading(bare, { verdict: 'picante', partnerships: [null, null] })
    expect(copy.headline).toBe('Partido picante')
    expect(copy.duels).toEqual([])
    expect(copy.teams.map(({ trait }) => trait)).toEqual(['Equilibrio total', 'Equilibrio total'])
  })
})
