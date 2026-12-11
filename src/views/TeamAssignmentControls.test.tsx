import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { TeamAssignmentControls } from './TeamAssignmentControls'

it('shows the current side of a roster player in a mixed draft without offering guest locks', () => {
  const player = { id: 'ana', name: 'Ana', baseRating: 70, learnedRating: 80, eloSeed: 70, icon: '⚽', color: '#000' }
  const proposal = { teamOne: { players: [{ id: 'guest:1' }] }, teamTwo: { players: [{ id: 'ana' }] } }
  const markup = renderToStaticMarkup(<TeamAssignmentControls players={[player]} proposal={proposal}
    assignments={new Map([['ana', 'teamTwo']])} onAssignmentChange={() => {}} onClear={() => {}} />)
  expect(markup).toContain('Equipos fijos · 1')
  expect(markup).not.toContain('guest:1')
})

it('offers a compact "Equipos fijos" toggle without the old heading and helper copy', () => {
  const markup = renderToStaticMarkup(<TeamAssignmentControls players={[]} proposal={null}
    assignments={new Map()} onAssignmentChange={() => {}} onClear={() => {}} />)
  expect(markup).toContain('📌')
  expect(markup).toContain('Equipos fijos')
  expect(markup).not.toContain('Fijar jugadores')
  expect(markup).not.toContain('Elegí qué jugadores')
  expect(markup).not.toContain('Asignar desde el plantel')
  expect(markup).not.toContain('<select')
})

it('places the leading call-up action in the same toolbar, before the toggle', () => {
  const markup = renderToStaticMarkup(<TeamAssignmentControls players={[]} proposal={null}
    assignments={new Map()} onAssignmentChange={() => {}} onClear={() => {}}
    leadingAction={<button type="button">Pegar desde WhatsApp</button>} />)
  const toolbar = markup.match(/<div class="callup-tools"[^>]*>(.*?)<\/div>/)?.[1] ?? ''
  expect(toolbar.indexOf('Pegar desde WhatsApp')).toBeGreaterThanOrEqual(0)
  expect(toolbar.indexOf('Pegar desde WhatsApp')).toBeLessThan(toolbar.indexOf('Equipos fijos'))
})

it('keeps the assignment mode opt-in while removing per-player select controls', () => {
  const player = { id: 'ana', name: 'Ana', baseRating: 70, learnedRating: 80, eloSeed: 70, icon: '⚽', color: '#000' }
  const markup = renderToStaticMarkup(<TeamAssignmentControls players={[player]} proposal={null}
    assignments={new Map()} onAssignmentChange={() => {}} onClear={() => {}} />)
  expect(markup).toContain('aria-pressed="false"')
  expect(markup).not.toContain('team-assignment-list')
  expect(markup).not.toContain('<select')
})
