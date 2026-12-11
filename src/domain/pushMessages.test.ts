import { describe, expect, it } from 'vitest'
import { renderNotification } from './pushMessages'

const matchId = '123e4567-e89b-42d3-a456-426614174000'
const playerId = '123e4567-e89b-42d3-a456-426614174001'
const data = (over: Record<string, unknown> = {}) => ({
  match_id: matchId, player_id: playerId, roster_name: 'Los del jueves', result: 'win', goal_difference: 2, ...over,
})

describe('renderNotification match_result', () => {
  it('renders a win with goal difference', () => {
    expect(renderNotification('match_result', data())).toEqual({
      title: 'Resultado cargado · Los del jueves',
      body: 'Ganó tu equipo por 2 goles. Mirá cómo quedó tu ficha.',
      url: '/#/mi-ficha',
      tag: `match-result-${matchId}`,
      topic: '123e4567e89b42d3a456426614174000',
    })
  })
  it('uses the singular', () =>
    expect(renderNotification('match_result', data({ goal_difference: 1 })).body).toBe('Ganó tu equipo por 1 gol. Mirá cómo quedó tu ficha.'))
  it('renders losses', () => {
    expect(renderNotification('match_result', data({ result: 'loss', goal_difference: 3 })).body)
      .toBe('Perdió tu equipo por 3 goles. Mirá cómo quedó tu ficha.')
    expect(renderNotification('match_result', data({ result: 'loss', goal_difference: null })).body)
      .toBe('Perdió tu equipo. Mirá cómo quedó tu ficha.')
  })
  it('omits the difference when zero or null', () => {
    expect(renderNotification('match_result', data({ goal_difference: 0 })).body).toBe('Ganó tu equipo. Mirá cómo quedó tu ficha.')
    expect(renderNotification('match_result', data({ goal_difference: null })).body).toBe('Ganó tu equipo. Mirá cómo quedó tu ficha.')
  })
  it('renders draws', () =>
    expect(renderNotification('match_result', data({ result: 'draw', goal_difference: 0 })).body).toBe('Empate. Mirá cómo quedó tu ficha.'))
  it('trims the roster name and stays small', () => {
    const out = renderNotification('match_result', data({ roster_name: `  ${'ñ'.repeat(80)}  ` }))
    expect(out.title).toBe(`Resultado cargado · ${'ñ'.repeat(80)}`)
    expect(new TextEncoder().encode(JSON.stringify(out)).length).toBeLessThan(3072)
    expect(out.topic).toHaveLength(32)
  })
  it.each([
    ['unknown kind', 'other', data()],
    ['bad match id', 'match_result', data({ match_id: 'nope' })],
    ['bad player id', 'match_result', data({ player_id: 5 })],
    ['bad result', 'match_result', data({ result: 'won' })],
    ['negative difference', 'match_result', data({ goal_difference: -1 })],
    ['too big difference', 'match_result', data({ goal_difference: 100 })],
    ['fractional difference', 'match_result', data({ goal_difference: 1.5 })],
    ['string difference', 'match_result', data({ goal_difference: '2' })],
    ['empty roster', 'match_result', data({ roster_name: '   ' })],
    ['long roster', 'match_result', data({ roster_name: 'a'.repeat(81) })],
    ['non string roster', 'match_result', data({ roster_name: 7 })],
    ['not an object', 'match_result', null],
  ])('throws on %s', (_name, kind, input) => expect(() => renderNotification(kind, input)).toThrow())
})
