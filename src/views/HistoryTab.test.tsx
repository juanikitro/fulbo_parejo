import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { HistoryEntry } from '../lib/repository'
import HistoryTab from './HistoryTab'

const entry = (guests?: HistoryEntry['guests']): HistoryEntry => ({
  id: 'm1', createdAt: '2026-08-01T20:00:00.000Z', outcome: 'team_one', goalDifference: 1,
  playerOffsets: [{ playerId: 'ana', playerName: 'Ana', offset: 0.2, performanceRating: 0 }], guests,
})
const render = (history: HistoryEntry[]) => renderToStaticMarkup(<HistoryTab history={history} saving={false} hasMore={false} loadingMore={false} onEdit={() => {}} onDelete={() => {}} onLoadMore={() => {}} />)

it('lists match guests with team and goals but without offsets', () => {
  const markup = render([entry([{ name: 'Luz', team: 1, goals: 2 }, { name: 'Beto', team: 2, goals: 0 }, { name: 'Ana Z', team: null, goals: null }])])
  expect(markup).toContain('Invitados:')
  expect(markup).toContain('Luz (Claro) · 2 goles')
  expect(markup).toContain('Beto (Oscuro) · 0 goles')
  expect(markup).toContain('Ana Z (sin asignar)')
  expect(markup).not.toContain('Luz (Claro) · 2 goles +')
})

it('shows no guest line for roster-only matches', () => {
  expect(render([entry([])])).not.toContain('Invitados')
  expect(render([entry()])).not.toContain('Invitados')
})
