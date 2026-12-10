import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import PlayerChemistryPanel from './PlayerChemistryPanel'

const players = [
  { id: 'bea', name: 'Beatriz', color: '#123456', icon: '⚽' },
  { id: 'cami', name: 'Camila', color: '#234567', icon: '🧤' },
  { id: 'dani', name: 'Daniel', color: '#345678', icon: '🦶' },
  { id: 'eli', name: 'Elisa', color: '#456789', icon: '👟' },
]

it('shows disjoint best and weakest teammate lists with counts and small-sample warnings', () => {
  const markup = renderToStaticMarkup(<PlayerChemistryPanel playerId="ana" players={players} pairs={[
    { playerIds: ['ana', 'bea'], score: 1, matches: 4 },
    { playerIds: ['cami', 'ana'], score: 0.75, matches: 4 },
    { playerIds: ['ana', 'dani'], score: 0.5, matches: 4 },
    { playerIds: ['ana', 'eli'], score: -0.25, matches: 1 },
    { playerIds: ['ana', 'missing'], score: -1, matches: 8 },
  ]} />)
  expect(markup).toMatch(/Mejor química.*Beatriz.*4 partidos juntos.*Menor química.*Elisa.*1 partido en equipo.*Poca evidencia/)
  expect(markup.match(/Beatriz/g)).toHaveLength(1)
  expect(markup).not.toContain('missing')
})

it('distinguishes a player with no shared history from one with no additional teammate to rank', () => {
  expect(renderToStaticMarkup(<PlayerChemistryPanel playerId="ana" players={players} pairs={[]} />)).toContain('Todavía no compartió equipo con otro jugador.')
  expect(renderToStaticMarkup(<PlayerChemistryPanel playerId="ana" players={players} pairs={[
    { playerIds: ['ana', 'bea'], score: 1, matches: 4 },
  ]} />)).toContain('No hay más compañeros para comparar.')
})
