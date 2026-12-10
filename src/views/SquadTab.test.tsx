import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import SquadTab from './SquadTab'
import type { Player } from '../domain/types'

it('shows the same operational rating used to sort the squad', () => {
  const players: Player[] = [
    { id: 'ana', name: 'Ana', baseRating: 9, learnedRating: 4, eloSeed: 9, icon: '⚽', color: '#000000' },
    { id: 'bea', name: 'Bea', baseRating: 5, learnedRating: 8, eloSeed: 5, icon: '⚽', color: '#000000' },
  ]
  const noop = () => {}
  const html = renderToStaticMarkup(<SquadTab players={players} activePlayers={players} latestOffsets={new Map()}
    onCreatePlayer={noop} onOpenPlayerDetail={noop} onEditPlayer={noop} onArchivePlayer={noop} onExport={noop} />)
  expect(html).toContain('6.80')
  expect(html).toContain('6.00')
  expect(html.indexOf('>Bea<')).toBeLessThan(html.indexOf('>Ana<'))
  expect(html).not.toContain('(4.00)')
})
