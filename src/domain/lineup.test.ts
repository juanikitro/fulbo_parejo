import { describe, expect, it } from 'vitest'
import { assignLineups, medianRating, standInKeeperRating, type LineupMember } from './lineup'
import { positionLine, type Position } from './types'

const member = (preferredPosition: Position, secondaryPosition?: Position, rating = 7): LineupMember =>
  ({ preferredPosition, secondaryPosition, rating })
const lineCount = (lineup: ReturnType<typeof assignLineups>['lineups'][number], line: string) =>
  lineup.filter((role) => role && positionLine[role.position] === line).length

describe('assignLineups', () => {
  it('plays a defender in his secondary attacking role when that evens the lines', () => {
    const { lineups: [one] } = assignLineups([member('DFC'), member('DFC', 'DC')], [member('DFC'), member('DC')])
    expect(one).toEqual([{ position: 'DFC', source: 'primary' }, { position: 'DC', source: 'secondary' }])
  })

  it('keeps every primary role when the lines are already even', () => {
    const { lineups, penalty } = assignLineups([member('DFC'), member('DC', 'DFC')], [member('DFC'), member('DC')])
    expect(lineups.flat().every((role) => role?.source === 'primary')).toBe(true)
    expect(penalty).toBe(0)
  })

  it('avoids five defenders against five forwards when secondary positions allow it', () => {
    const { lineups } = assignLineups(
      Array.from({ length: 5 }, () => member('DFC', 'DC')),
      Array.from({ length: 5 }, () => member('DC', 'DFC')),
    )
    for (const lineup of lineups) {
      expect(lineCount(lineup, 'defence')).toBeGreaterThanOrEqual(2)
      expect(lineCount(lineup, 'attack')).toBeGreaterThanOrEqual(2)
    }
    expect(lineCount(lineups[0], 'defence')).toBe(lineCount(lineups[1], 'defence'))
  })

  it('gives a team without midfield a midfielder from a secondary position', () => {
    const team = () => [member('DFC', 'MC'), member('DFC', 'MC'), member('DFI'), member('DFD'), member('DC')]
    const { lineups } = assignLineups(team(), team())
    for (const lineup of lineups) expect(lineCount(lineup, 'midfield')).toBeGreaterThanOrEqual(1)
  })

  it('puts a secondary goalkeeper in goal when the team has no primary keeper', () => {
    const { lineups: [one, two] } = assignLineups([member('DFC', 'PO'), member('MC')], [member('PO'), member('MC')])
    expect(one[0]).toEqual({ position: 'PO', source: 'secondary' })
    expect(two[0]).toEqual({ position: 'PO', source: 'primary' })
  })

  it('chooses the lower-rated stand-in keeper when lines do not decide', () => {
    const { lineups: [one] } = assignLineups([member('MC', 'PO', 9), member('MC', 'PO', 4)], [member('PO'), member('MC')])
    expect(one.map((role) => role?.position)).toEqual(['MC', 'PO'])
  })
})

describe('stand-in keeper rating', () => {
  it('rates a stand-in a fixed percentage below the opposing primary keeper', () => {
    expect(standInKeeperRating(6, 7)).toBeCloseTo(5.4)
  })

  it('applies the same relative discount on any rating scale', () => {
    expect(standInKeeperRating(60, 70)).toBeCloseTo(54)
    expect(standInKeeperRating(53.28, 50)).toBeCloseTo(47.952)
  })

  it('falls back to the call-up median when the opponent has no primary keeper', () => {
    expect(standInKeeperRating(undefined, medianRating([9, 3, 8, 4]))).toBe(6)
  })
})
