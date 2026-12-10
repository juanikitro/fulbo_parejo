import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import PlayerDetail from './PlayerDetail'

const player = { id: 'ana', name: 'Ana', baseRating: 6, learnedRating: 8, eloSeed: 6, icon: '⚽', color: '#000000' }

it('identifies the ratings separately and lets managers reset only the learned rating', () => {
  const html = renderToStaticMarkup(<PlayerDetail player={player} history={[]} loading={false}
    error={null} onClose={() => {}} onReset={() => {}} saving={false} />)
  expect(html).toContain('7.20')
  expect(html).toContain('media inicial')
  expect(html).toContain('media aprendida')
  expect(html).toContain('Reiniciar media aprendida')
})

it('does not show a zero record when match history failed to load', () => {
  const html = renderToStaticMarkup(<PlayerDetail player={player} history={[]} loading={false}
    error="No se pudieron cargar los partidos." onClose={() => {}} saving={false} />)
  expect(html).toContain('No se pudieron cargar los partidos.')
  expect(html).not.toContain('Resumen personal')
  expect(html).not.toContain('Reiniciar media aprendida')
})
