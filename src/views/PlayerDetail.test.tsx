import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { chemistryPairsFromHistory } from '../domain/chemistry'
import PlayerChemistryPanel from './PlayerChemistryPanel'
import PlayerDetail from './PlayerDetail'

const player = { id: 'ana', name: 'Ana', baseRating: 6, learnedRating: 8, eloSeed: 6, icon: '⚽', color: '#000000' }

it('identifies the ratings separately and lets managers reset only the learned rating', () => {
  const html = renderToStaticMarkup(<PlayerDetail player={player} history={[]} loading={false}
    error={null} onClose={() => {}} onReset={() => {}} saving={false} />)
  expect(html).toContain('7.20')
  expect(html).toContain('media inicial')
  expect(html).toContain('media aprendida')
  expect(html).toContain('Reiniciar media aprendida')
  expect(html).toContain('player-rating-reset-inline')
})

it('does not show a zero record when match history failed to load', () => {
  const html = renderToStaticMarkup(<PlayerDetail player={player} history={[]} loading={false}
    error="No se pudieron cargar los partidos." onClose={() => {}} saving={false} />)
  expect(html).toContain('No se pudieron cargar los partidos.')
  expect(html).not.toContain('Resumen personal')
  expect(html).not.toContain('Reiniciar media aprendida')
})

it('renders real pair insights alongside ratings and match details', () => {
  const teammate = { ...player, id: 'beto', name: 'Beto' }
  const pairs = chemistryPairsFromHistory([{ outcome: 'team_one', teams: [['ana', 'beto'], ['cami', 'dani']] }])
  const html = renderToStaticMarkup(<PlayerDetail player={player} history={[{
    id: 'match', createdAt: '2026-08-01T12:00:00Z', result: 'win', goalDifference: 1,
    performanceRating: 0, offset: 0.05, goals: 0,
  }]} loading={false} error={null} onClose={() => {}} saving={false}
    chemistryPanel={<PlayerChemistryPanel playerId={player.id} players={[player, teammate]} pairs={pairs} />} />)

  expect(html).toContain('media aprendida')
  expect(html).toContain('Goles del jugador: 0')
  expect(html).toContain('Química con compañeros')
  expect(html).toContain('Beto')
  expect(html).toContain('1 partido en equipo · Poca evidencia')
  expect(html).toContain('+0.25')
})
