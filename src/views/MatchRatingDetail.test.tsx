import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HistoryEntry } from '../lib/repository'
import { describeMatchOutlook, MatchRatingDetail } from './MatchRatingDetail'
import { explainMatchRatings } from '../domain/ratingExplanation'

type Participant = HistoryEntry['playerOffsets'][number]
const participant = (playerId: string, team: 1 | 2, offset: number, ratingAfter: number | null, performanceRating: Participant['performanceRating'] = 0): Participant =>
  ({ playerId, playerName: playerId, team, offset, ratingAfter, ratingSdAfter: 6, performanceRating })

// Claro 55 vs Oscuro 45 -> Claro expected to win by 1.5; it won by 1.
const entry = (overrides: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id: 'm1', createdAt: '2026-12-11T20:00:00.000Z', outcome: 'team_one', goalDifference: 1,
  playerOffsets: [participant('Agus', 1, -0.2, 59.8, 2), participant('Darda', 1, -0.8, 49.2, 0), participant('Juani', 2, 0.3, 40.3), participant('Bauti', 2, 0.25, 50.25)],
  ...overrides,
})
const outlook = (overrides: Partial<HistoryEntry> = {}) => describeMatchOutlook(explainMatchRatings(entry(overrides))!, entry(overrides))

describe('describeMatchOutlook', () => {
  it('explains a winner that did worse than expected', () => {
    expect(outlook()).toEqual({
      expected: 'Claro llegaba como favorito por 1.50 goles.',
      actual: 'Ganó Claro por 1.',
      verdict: 'Claro rindió 0.50 goles menos de lo esperado: por el resultado, sus jugadores bajan y los de Oscuro suben, aunque Claro haya ganado.',
    })
  })

  it('explains a loser that did better than expected', () => {
    expect(outlook({ outcome: 'team_two', goalDifference: 1 }).verdict)
      .toBe('Oscuro rindió 2.50 goles más de lo esperado: por el resultado, sus jugadores suben y los de Claro bajan.')
  })

  it('says how a win without goal difference and a clamped margin count', () => {
    expect(outlook({ goalDifference: null }).actual).toBe('Ganó Claro (sin diferencia cargada: cuenta como 1.5).')
    expect(outlook({ outcome: 'team_two', goalDifference: 9 }).actual).toBe('Ganó Oscuro por 9 (cuenta como 6).')
    expect(outlook({ outcome: 'draw', goalDifference: 0 }).actual).toBe('Empate.')
  })

  it('calls even teams and results close to the prediction', () => {
    const even = entry({ playerOffsets: [participant('A', 1, 0.01, 50.01), participant('B', 2, -0.01, 49.99)], outcome: 'draw', goalDifference: 0 })
    expect(describeMatchOutlook(explainMatchRatings(even)!, even)).toMatchObject({
      expected: 'Los equipos llegaban parejos.',
      verdict: 'Salió casi como se esperaba: el resultado mueve poco las medias.',
    })
  })
})

describe('MatchRatingDetail', () => {
  const render = (value: HistoryEntry) => renderToStaticMarkup(<MatchRatingDetail entry={value} onClose={() => undefined} />)

  it('shows every player with the result share and the vote share of the change', () => {
    const html = render(entry())
    expect(html).toContain('role="dialog"')
    expect(html).toContain('Claro llegaba como favorito por 1.50 goles.')
    expect(html).toContain('Claro · media 55.00')
    expect(html).toContain('Oscuro · media 45.00')
    expect(html).toMatch(/Agus<\/strong><span[^>]*>-0\.20</)
    expect(html).toContain('Resultado vs. lo esperado -0.70')
    expect(html).toContain('Voto Muy bien +0.50')
    expect(html).toContain('Voto Normal -0.50')
  })

  it('falls back to the totals when the match lacks the stored ratings', () => {
    const html = render(entry({ playerOffsets: [participant('Agus', 1, 0.5, null), participant('Juani', 2, -0.5, null)] }))
    expect(html).toContain('No hay datos guardados para desglosar este partido.')
    expect(html).not.toContain('Resultado vs. lo esperado')
  })
})
