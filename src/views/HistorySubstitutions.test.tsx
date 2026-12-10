import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import HistorySubstitutions from './HistorySubstitutions'

const slots = [
  { playerId: 'a', team: 1 as const, ordinal: 0, originalPlayerId: 'a' },
  { playerId: 'b', team: 2 as const, ordinal: 0, originalPlayerId: 'b' },
]

it('exposes an accessible change action for each player and keeps both historical sides explicit', () => {
  const html = renderToStaticMarkup(<HistorySubstitutions slots={slots} players={[
    { id: 'a', name: 'Ana', active: true }, { id: 'b', name: 'Beto', active: true },
    { id: 'c', name: 'Cami', active: true }, { id: 'd', name: 'Dani', active: true },
  ]} unassignedPlayerId="d" drafts={new Map()} saving={false} onChange={() => undefined} />)
  expect(html).toContain('aria-label="Equipo Claro"')
  expect(html).toContain('aria-label="Equipo Oscuro"')
  expect(html).toContain('aria-label="Cambiar jugador de Ana"')
  expect(html).toContain('aria-label="Cambiar jugador de Beto"')
  expect(html).not.toContain('<select')
})
