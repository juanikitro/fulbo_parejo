import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import RatingAssessment from './RatingAssessment'
import type { Player } from '../domain/types'

const players: Player[] = ['Ana', 'Beto', 'Cami'].map((name, index) => ({ id: name, name, baseRating: 70 - index * 5, learnedRating: 70 - index * 5, eloSeed: 70, icon: '⚽', color: '#000000' }))

it('opens on the player selection step as an accessible dialog', () => {
  const html = renderToStaticMarkup(<RatingAssessment players={players} onClose={() => {}} onApply={async () => {}} />)
  expect(html).toContain('role="dialog"')
  expect(html).toContain('aria-modal="true"')
  expect(html).toContain('PASO 1 DE 3')
  expect(html).toContain('Empezar a comparar')
  expect(html).toContain('Jugadores (3 de 3)')
  expect(html).not.toContain('disabled=""')
  for (const { name } of players) expect(html).toContain(name)
})

it('lists goalkeepers last, even when they rate higher, and says they are compared only among themselves', () => {
  const keeper: Player = { id: 'Gus', name: 'Gus', baseRating: 90, learnedRating: 90, eloSeed: 70, icon: '🧤', color: '#000000', preferredPosition: 'PO' }
  const html = renderToStaticMarkup(<RatingAssessment players={[keeper, ...players]} onClose={() => {}} onApply={async () => {}} />)
  expect(html.indexOf('Gus')).toBeGreaterThan(html.indexOf('Cami'))
  expect(html).toContain('Los arqueros se comparan solo entre ellos, al final.')
})

it('omits the goalkeeper note when no goalkeeper is listed', () => {
  const html = renderToStaticMarkup(<RatingAssessment players={players} onClose={() => {}} onApply={async () => {}} />)
  expect(html).not.toContain('Los arqueros se comparan')
})
