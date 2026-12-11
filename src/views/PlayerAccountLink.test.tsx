import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import PlayerDetail from './PlayerDetail'
import PlayerAccountLink from './PlayerAccountLink'
import MyPlayerPage from './MyPlayerPage'

const player = { id: 'ana', name: 'Ana', baseRating: 60, learnedRating: 62, eloSeed: 60, icon: '⚽', color: '#000000' }

it('renders the account section inside the player detail for managers', () => {
  const html = renderToStaticMarkup(<PlayerDetail player={player} history={[]} loading={false} error={null} onClose={() => {}} saving={false}
    accountLink={<PlayerAccountLink rosterId="r" player={player} />} />)
  expect(html).toContain('Cuenta del jugador')
  expect(html).toContain('Cargando cuenta…')
})

it('omits the account section when no slot is given (viewers)', () => {
  const html = renderToStaticMarkup(<PlayerDetail player={player} history={[]} loading={false} error={null} onClose={() => {}} saving={false} />)
  expect(html).not.toContain('Cuenta del jugador')
})

it('starts Mi ficha linking a pending token, with a way back to the rosters', () => {
  const html = renderToStaticMarkup(<MyPlayerPage token="t" themeControl={null} onOpenRoster={() => {}} onLogout={() => {}} />)
  expect(html).toContain('Vinculando tu ficha…')
  expect(html).toContain('Ir a planteles')
})
