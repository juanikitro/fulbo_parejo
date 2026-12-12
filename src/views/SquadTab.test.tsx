import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import SquadTab from './SquadTab'
import type { Player } from '../domain/types'

it('shows the same operational rating used to sort the squad', () => {
  const players: Player[] = [
    { id: 'ana', name: 'Ana', baseRating: 9, learnedRating: 4, eloSeed: 9, icon: '⚽', color: '#000000' },
    { id: 'bea', name: 'Bea', baseRating: 5, learnedRating: 8, eloSeed: 5, icon: '⚽', color: '#000000' },
  ]
  const noop = () => {}
  const html = renderToStaticMarkup(<SquadTab players={players} activePlayers={players} latestOffsets={new Map()}
    onCreatePlayer={noop} onOpenPlayerDetail={noop} onEditPlayer={noop} onArchivePlayer={noop} onExport={noop} onAssessRatings={noop} />)
  expect(html).toContain('8.00')
  expect(html).toContain('4.00')
  expect(html.indexOf('>Bea<')).toBeLessThan(html.indexOf('>Ana<'))
  expect(html).not.toContain('(4.00)')
  expect(html).toContain('Reajustar medias')
})

it('shows uncertainty with a certainty badge and gates the assessment on three players', () => {
  const make = (id: string, ratingSd?: number): Player => ({ id, name: id, baseRating: 70, learnedRating: 70, eloSeed: 70, ratingSd, icon: '⚽', color: '#000000' })
  const noop = () => {}
  const two = [make('a', 1), make('b', 0.9)]
  const small = renderToStaticMarkup(<SquadTab players={two} activePlayers={two} latestOffsets={new Map()} onCreatePlayer={noop} onOpenPlayerDetail={noop} onEditPlayer={noop} onArchivePlayer={noop} onExport={noop} onAssessRatings={noop} />)
  expect(small).toMatch(/<button[^>]*disabled=""[^>]*><span aria-hidden="true">⚖️<\/span>Reajustar medias/)
  const three = [make('a', 1), make('b', 0.9), make('c', 10)]
  const html = renderToStaticMarkup(<SquadTab players={three} activePlayers={three} latestOffsets={new Map()} onCreatePlayer={noop} onOpenPlayerDetail={noop} onEditPlayer={noop} onArchivePlayer={noop} onExport={noop} onAssessRatings={noop} />)
  expect(html).not.toMatch(/disabled=""[^>]*><span aria-hidden="true">⚖️<\/span>Reajustar medias/)
  expect(html).toContain('± 1.00')
  expect(html).toContain('Confiable')
  expect(html).toContain('Recién llegado')
})

it('renders swipe action buttons and keeps the visible edit and archive buttons', () => {
  const players: Player[] = [{ id: 'ana', name: 'Ana', baseRating: 9, learnedRating: 4, eloSeed: 9, icon: '⚽', color: '#000000' }]
  const noop = () => {}
  const html = renderToStaticMarkup(<SquadTab players={players} activePlayers={players} latestOffsets={new Map()}
    onCreatePlayer={noop} onOpenPlayerDetail={noop} onEditPlayer={noop} onArchivePlayer={noop} onExport={noop} onAssessRatings={noop} />)
  expect(html).toContain('aria-label="Editar Ana"')
  expect(html).toContain('aria-label="Archivar Ana"')
  expect(html).toMatch(/swipe-action-danger[^>]*>Archivar</)
  expect(html).toMatch(/swipe-action-edit[^>]*>Editar</)
  expect(html).not.toContain('pull-indicator')
})

it('shows the pull indicator only when a refresh handler is provided', () => {
  const noop = () => {}
  const html = renderToStaticMarkup(<SquadTab players={[]} activePlayers={[]} latestOffsets={new Map()}
    onCreatePlayer={noop} onOpenPlayerDetail={noop} onEditPlayer={noop} onArchivePlayer={noop} onExport={noop} onAssessRatings={noop} onRefresh={async () => {}} />)
  expect(html).toContain('pull-indicator')
})

it('never offers the contacts import, even where the Contact Picker exists', () => {
  const noop = () => {}
  vi.stubGlobal('navigator', { contacts: {} })
  vi.stubGlobal('window', { ContactsManager: class {} })
  try {
    const html = renderToStaticMarkup(<SquadTab players={[]} activePlayers={[]} latestOffsets={new Map()} onCreatePlayer={noop}
      onOpenPlayerDetail={noop} onEditPlayer={noop} onArchivePlayer={noop} onExport={noop} onAssessRatings={noop} />)
    expect(html).not.toContain('Desde contactos')
    expect(html).toContain('Reajustar medias')
    expect(html).toContain('Crear jugador')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('offers search, sorting and filters for every player attribute', () => {
  const noop = () => {}
  const players: Player[] = [{ id: 'ana', name: 'Ana', baseRating: 7, learnedRating: 7, eloSeed: 7, preferredPosition: 'DFC', secondaryPosition: 'MC', icon: '⚽', color: '#000000' }]
  const html = renderToStaticMarkup(<SquadTab players={players} activePlayers={players} latestOffsets={new Map()} onCreatePlayer={noop} onOpenPlayerDetail={noop} onEditPlayer={noop} onArchivePlayer={noop} onExport={noop} onAssessRatings={noop} />)
  for (const label of ['Buscar jugador', 'Ordenar por', 'Posición', 'Certeza', 'Último partido', 'Media mínima', 'Media máxima']) expect(html).toContain(`<span>${label}</span>`)
  expect(html).toContain('Mediocampistas')
  expect(html).toContain('Sin posición')
  expect(html).toContain('DFC · Defensor central / MC')
  expect(html).not.toContain('Limpiar filtros')
})
