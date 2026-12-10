import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { TeamAssignmentControls } from './TeamAssignmentControls'

it('shows the current side of a roster player in a mixed draft without offering guest locks', () => {
  const player = { id: 'ana', name: 'Ana', baseRating: 70, learnedRating: 80, eloSeed: 70, icon: '⚽', color: '#000' }
  const proposal = { teamOne: { players: [{ id: 'guest:1' }] }, teamTwo: { players: [{ id: 'ana' }] } }
  const markup = renderToStaticMarkup(<TeamAssignmentControls players={[player]} proposal={proposal}
    assignments={new Map([['ana', 'teamTwo']])} onAssignmentChange={() => {}} onClear={() => {}} />)
  expect(markup).toContain('Fijar jugadores')
  expect(markup).toContain('Actual: Oscuro')
  expect(markup).not.toContain('guest:1')
})
