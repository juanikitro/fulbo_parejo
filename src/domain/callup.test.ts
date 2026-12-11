import { describe, expect, it } from 'vitest'
import { groupCallupPlayers } from './callup'
import type { Player, Position } from './types'

const player = (id: string, preferredPosition?: Position, secondaryPosition?: Position): Player => ({
  id,
  name: id,
  baseRating: 6,
  learnedRating: 6,
  eloSeed: 6,
  preferredPosition,
  secondaryPosition,
  icon: '⚽',
  color: '#000000',
})

const summary = (groups: ReturnType<typeof groupCallupPlayers>) =>
  groups.map(({ label, entries }) => [label, entries.map(({ player: entry, secondary }) => secondary ? `${entry.id}*` : entry.id)])

describe('groupCallupPlayers', () => {
  it('orders position lines and leaves players without a position last', () => {
    const groups = groupCallupPlayers([
      player('sin-posicion'),
      player('delantero', 'DC'),
      player('defensor', 'DFC'),
      player('arquero', 'PO'),
      player('mediocampista', 'MC'),
    ])

    expect(summary(groups)).toEqual([
      ['Porteros', ['arquero']],
      ['Defensores', ['defensor']],
      ['Mediocampistas', ['mediocampista']],
      ['Delanteros', ['delantero']],
      ['Sin posición', ['sin-posicion']],
    ])
  })

  it('lists secondary goalkeepers after the real ones, marked, while keeping them in their own line', () => {
    const groups = groupCallupPlayers([
      player('suplente', 'MC', 'PO'),
      player('arquero', 'PO'),
      player('defensor', 'DFC', 'MC'),
    ])

    expect(summary(groups)).toEqual([
      ['Porteros', ['arquero', 'suplente*']],
      ['Defensores', ['defensor']],
      ['Mediocampistas', ['suplente']],
    ])
  })

  it('shows the goalkeeper line when only secondary goalkeepers exist', () => {
    expect(summary(groupCallupPlayers([player('suplente', 'DC', 'PO')]))).toEqual([
      ['Porteros', ['suplente*']],
      ['Delanteros', ['suplente']],
    ])
  })
})
