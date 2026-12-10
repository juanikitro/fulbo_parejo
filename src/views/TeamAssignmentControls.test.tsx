import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { TeamAssignmentControls } from './TeamAssignmentControls'

it('shows the current side of a roster player in a mixed draft without offering guest locks', () => {
  const player = { id: 'ana', name: 'Ana', baseRating: 70, learnedRating: 80, eloSeed: 70, icon: '⚽', color: '#000' }
  const proposal = { teamOne: { players: [{ id: 'guest:1' }] }, teamTwo: { players: [{ id: 'ana' }] } }
  const markup = renderToStaticMarkup(<TeamAssignmentControls players={[player]} proposal={proposal}
    assignments={new Map([['ana', 'teamTwo']])} onAssignmentChange={() => {}} onClear={() => {}} />)
  expect(markup).toContain('Fijar jugadores')
  expect(markup).toContain('Fijar jugadores · 1')
  expect(markup).not.toContain('guest:1')
})

it('keeps the assignment affordance visible with no callup and offers team buttons in assignment mode', () => {
  const markup = renderToStaticMarkup(<TeamAssignmentControls players={[]} proposal={null}
    assignments={new Map()} onAssignmentChange={() => {}} onClear={() => {}} />)
  expect(markup).toContain('Fijar jugadores')
  expect(markup).toContain('Asignar desde el plantel')
  expect(markup).not.toContain('<select')
})

it('keeps the assignment mode opt-in while removing per-player select controls', () => {
  const player = { id: 'ana', name: 'Ana', baseRating: 70, learnedRating: 80, eloSeed: 70, icon: '⚽', color: '#000' }
  const markup = renderToStaticMarkup(<TeamAssignmentControls players={[player]} proposal={null}
    assignments={new Map()} onAssignmentChange={() => {}} onClear={() => {}} />)
  expect(markup).toContain('aria-pressed="false"')
  expect(markup).not.toContain('<select')
})
