import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import PlayerCard from './PlayerCard'

it('renders the band, streak, partner and evolution without the exact rating', () => {
  const html = renderToStaticMarkup(<PlayerCard card={{
    name: 'Santi', icon: '⚡', color: '#ffb36e', rosterName: 'Los del jueves', position: 'DC',
    band: { label: 'Crack', range: '70–79', tier: 4 }, record: { win: 7, draw: 0, loss: 1 },
    streak: { result: 'win', count: 5 }, partner: { name: 'Lean', matches: 6 }, evolution: [70.25, 72.5, 74.75],
  }} />)
  for (const text of ['Crack', 'Nivel 70–79', '5 victorias seguidas', 'Lean · 6 juntos', 'Delantero central', 'Los del jueves', 'Compartir figurita', '<polyline'])
    expect(html).toContain(text)
  expect(html).not.toMatch(/74\.75|72\.5|70\.25/)
})
