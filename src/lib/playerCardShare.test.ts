import { describe, expect, it } from 'vitest'
import type { PlayerCardModel } from '../domain/playerCard'
import { formatPlayerCardShareText, playerCardFileName, sparklinePoints } from './playerCardShare'

const model: PlayerCardModel = {
  name: 'Santi', icon: '⚡', color: '#ffb36e', rosterName: 'Los del jueves', position: 'DC',
  band: { label: 'Crack', range: '70–79', tier: 4 }, record: { win: 7, draw: 0, loss: 1 },
  streak: { result: 'win', count: 5 }, partner: { name: 'Lean', matches: 6 }, evolution: [70.2, 72.1, 74.8],
}

describe('formatPlayerCardShareText', () => {
  it('shares the band and never the exact rating', () => {
    const text = formatPlayerCardShareText(model)
    expect(text).toBe([
      'Santi · Los del jueves',
      'Nivel: Crack (70–79)',
      'Racha: 5 victorias seguidas',
      'Mejor dupla: Lean (6 partidos juntos)',
      'Récord: 7G 0E 1P',
      'Fulbo Parejo',
    ].join('\n'))
    expect(text).not.toMatch(/74|72|70\.2/)
  })

  it('leaves out the partner line without a best partner', () => {
    expect(formatPlayerCardShareText({ ...model, partner: null, streak: null, record: { win: 0, draw: 0, loss: 0 } }))
      .toBe('Santi · Los del jueves\nNivel: Crack (70–79)\nRacha: Sin partidos\nRécord: 0G 0E 0P\nFulbo Parejo')
  })
})

describe('sparklinePoints', () => {
  it('stretches the values over the box, higher ratings drawn higher', () => {
    expect(sparklinePoints([60, 70, 65], 100, 40)).toEqual([[0, 40], [50, 0], [100, 20]])
  })

  it('draws a flat middle line for one value or equal values, nothing for none', () => {
    expect(sparklinePoints([64], 100, 40)).toEqual([[0, 20], [100, 20]])
    expect(sparklinePoints([64, 64], 100, 40)).toEqual([[0, 20], [100, 20]])
    expect(sparklinePoints([], 100, 40)).toEqual([])
  })
})

describe('playerCardFileName', () => {
  it('builds a safe png name from the player name', () => {
    expect(playerCardFileName('Santi Pérez')).toBe('figurita-santi-perez.png')
    expect(playerCardFileName('***')).toBe('figurita.png')
  })
})
