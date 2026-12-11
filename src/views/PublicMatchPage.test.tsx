import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PublicMatchView } from './PublicMatchPage'
import { MatchDetailsFields } from './PublicMatchShare'
import type { PublicMatch } from '../domain/publicMatch'

vi.mock('../lib/supabase', () => ({ supabase: null }))

const player = (name: string, position: PublicMatch['lineup']['teams'][0]['players'][0]['position'], guest = false) =>
  ({ name, icon: '⚽', color: '#ff8800', position, secondary: false, guest })
const match: PublicMatch = {
  venue: 'El Globito', kickoffDate: '2026-12-17', kickoffTime: '21:00', expiresAt: '2026-12-25T00:00:00Z',
  lineup: { teams: [
    { name: 'Equipo Claro', players: [player('Ana', 'PO'), player('Zoe', 'DC')] },
    { name: 'Equipo Oscuro', players: [player('Beto', 'DFC'), player('Teo', null, true)] },
  ], unassigned: player('Luz', null, true) },
  reading: { verdict: 'calcado', partnerships: [['Ana', 'Zoe'], null] },
}

describe('PublicMatchView', () => {
  const html = renderToStaticMarkup(<PublicMatchView match={match} />)

  it('shows the fixture header, both teams, the board, the reading and the growth call to action', () => {
    expect(html).toContain('<h1 class="pm-title">El Globito</h1>')
    expect(html).toContain('21hs · Jueves 17/12')
    expect(html).toContain('Teo (invitado)')
    expect(html).toContain('Sin asignar: <strong>Luz (invitado)</strong>')
    expect(html).toContain('Así forman en la cancha')
    expect(html).toContain('Partido calcado')
    expect(html).toContain('Choque en el área')
    expect(html).toContain('Dupla con historia: Ana y Zoe')
    expect(html).toMatch(/<a class="pm-cta-link" href="\/">Armá el partido de tu grupo/)
  })

  it('falls back to a generic title without venue or time', () => {
    const bare = renderToStaticMarkup(<PublicMatchView match={{ ...match, venue: null, kickoffDate: null, kickoffTime: null }} />)
    expect(bare).toContain('Así quedaron los equipos')
    expect(bare).not.toContain('pm-when')
  })
})

describe('MatchDetailsFields', () => {
  it('labels every optional field and previews the header', () => {
    const html = renderToStaticMarkup(<MatchDetailsFields details={{ venue: 'El Globito', date: '2026-12-17', time: '21:00' }} onChange={() => undefined} />)
    for (const label of ['Cancha', 'Día', 'Hora']) expect(html).toMatch(new RegExp(`<label for="[^"]+">${label}<input id=`))
    expect(html).toContain('El Globito · 21hs · Jueves 17/12')
    expect(renderToStaticMarkup(<MatchDetailsFields details={{ venue: '', date: '', time: '' }} onChange={() => undefined} />)).not.toContain('match-details-preview')
  })
})
