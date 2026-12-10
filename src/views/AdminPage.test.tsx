import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AdminSummary } from '../admin/types'
import AdminPage, { AdminDetailItem, AdminOverview } from './AdminPage'

describe('aggregate administrative dashboard', () => {
  it('shows a permission/loading state, never assumed metrics, before a server response', () => {
    const html = renderToStaticMarkup(<AdminPage onExit={() => {}} />)
    expect(html).toContain('Verificando el permiso')
    expect(html).toContain('Volver a Fulbo Parejo')
    expect(html).not.toContain('Usuarios registrados')
  })

  it('renders aggregate data and distinguishes missing completion from a measured zero', () => {
    const summary: AdminSummary = {
      range: { preset: 'all', from: null, to: null, label: 'Histórico' },
      kpis: {
        registeredUsers: 4, registeredUsersInPeriod: 4, recentSignIns: 0, rosters: 1, rostersCreated: 1,
        activePlayers: 0, archivedPlayers: 0, playersPerRoster: 0, matchesCreated: 0, confirmedMatches: 0,
        completedMatches: 0, completionRate: null, invitationsCreated: 0, accepted: 0, pending: 0, expired: 0, averageTeamSize: null,
      },
      series: [],
      adoption: { registered: 4, rosterActivity: 1, rosterWithPlayer: 0, rosterWithMatch: 0, rosterWithResult: 0 },
      distributions: { playersPerRoster: [], positions: [], withoutPosition: 0, ratingScale: [], performance: [], results: { withResult: 0, withoutResult: 0, staleConfirmed: 0 } },
      definitions: [{ kind: 'unavailable', text: 'No se miden sesiones de producto.' }],
    }
    const html = renderToStaticMarkup(<AdminOverview summary={summary} />)
    expect(html).toContain('Usuarios registrados</p><strong>4')
    expect(html).toContain('Partidos completos</p><strong>0')
    expect(html).toContain('Finalización</p><strong>—')
    expect(html).toContain('No disponible')
    expect(html).toContain('No hay actividad persistida')
    expect(html).not.toContain('Detalle protegido')
  })
})

describe('admin player detail positions', () => {
  it.each([
    ['PO', 'Portero'], ['DFI', 'Lateral izquierdo'], ['DFC', 'Defensor central'], ['DFD', 'Lateral derecho'],
    ['MC', 'Mediocampista central'], ['MD', 'Mediocampista derecho'], ['MI', 'Mediocampista izquierdo'],
    ['DC', 'Delantero central'], ['EI', 'Extremo izquierdo'], ['ED', 'Extremo derecho'],
    ['goalkeeper', 'Arquero'], ['defender', 'Defensor'], ['midfielder', 'Mediocampista'], ['forward', 'Delantero'],
    [null, 'Sin posición'], ['toString', 'Sin posición'],
  ])('renders %s as %s', (position, expected) => {
    const html = renderToStaticMarkup(<AdminDetailItem row={{ label: 'Jugador sintético', position }} />)
    expect(html).toBe(`<li>Jugador sintético · ${expected}</li>`)
  })
})
