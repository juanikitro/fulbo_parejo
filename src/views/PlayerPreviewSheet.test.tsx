import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Player } from '../domain/types'
import { describePlayerPreview, PlayerPreviewSheet } from './PlayerPreviewSheet'

const player: Player = { id: 'p1', name: 'Juani', baseRating: 60, learnedRating: 63.456, eloSeed: 60, ratingSd: 4.2, preferredPosition: 'MC', secondaryPosition: 'DC', icon: '⚽', color: '#2f9e44' }

describe('describePlayerPreview', () => {
  it('shows the rating with its uncertainty and both positions', () => {
    expect(describePlayerPreview(player)).toEqual({ rating: '63.46', uncertainty: '4.20', positions: 'MC · DC' })
  })

  it('omits what the player does not have', () => {
    expect(describePlayerPreview({ ...player, ratingSd: undefined, preferredPosition: undefined, secondaryPosition: undefined }))
      .toEqual({ rating: '63.46', uncertainty: null, positions: null })
  })
})

describe('PlayerPreviewSheet', () => {
  it('renders a dialog with the name, rating ± uncertainty, positions and the Ver ficha button', () => {
    const html = renderToStaticMarkup(<PlayerPreviewSheet player={player} onClose={() => undefined} onOpenDetail={() => undefined} />)
    expect(html).toContain('role="dialog"')
    expect(html).toContain('Juani')
    expect(html).toContain('63.46')
    expect(html).toContain('± 4.20')
    expect(html).toContain('MC · DC')
    expect(html).toContain('Ver ficha')
    expect(html).toContain('sheet-grab')
  })
})
