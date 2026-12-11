import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import WhatsAppListImport from './WhatsAppListImport'
import type { Player } from '../domain/types'

const player = (id: string, name: string): Player => ({ id, name, baseRating: 50, learnedRating: 50, eloSeed: 50, icon: '⚽', color: '#000' })
const players = [player('juan', 'Juan'), player('nicolas', 'Nicolás')]
const render = (initialText?: string, hasSelection = false) => renderToStaticMarkup(<WhatsAppListImport players={players} scale={100} rosterMean={50}
  hasSelection={hasSelection} initialText={initialText} onApply={async () => ({ created: new Map(), failed: new Map() })} onClose={() => {}} />)

it('starts on the paste step with nothing applied yet', () => {
  const markup = render()
  expect(markup).toContain('Pegá la lista del grupo')
  expect(markup).toContain('<textarea')
  expect(markup).toContain('PASO 1 DE 2')
  expect(markup).not.toContain('Convocar')
})

it('reviews each line: exact match selected, similar one asks, unknown one is created', () => {
  const markup = render('Lista jueves 21hs\n1. Juan\n2. Nico\n3. Bartolomé\n4.')
  expect(markup).toContain('Revisá la lista')
  expect(markup).toMatch(/<li class="summary-matched"><b>1<\/b>/)
  expect(markup).toMatch(/<li class="summary-confirm attention"><b>1<\/b>/)
  expect(markup).toMatch(/<li class="summary-create"><b>1<\/b>/)
  expect(markup).toContain('¿Quién es?')
  expect(markup).toContain('apodo conocido')
  expect(markup).not.toContain('Elegí quién es, o si es otra persona.')
  expect(markup).toContain('Confirmá 1 nombre')
  expect(markup).toMatch(/<button type="button" class="save-player" disabled="">Confirmá 1 nombre/)
  expect(markup).toContain('Media inicial de los nuevos')
  expect(markup).toContain('value="Bartolomé"')
  expect(markup).toContain('2 líneas ignoradas')
})

it('enables applying once nothing is pending, and offers to replace only an existing call-up', () => {
  const markup = render('1. Juan\n2. Bartolomé', true)
  expect(markup).toMatch(/<button type="button" class="save-player">Convocar 2 ✓/)
  expect(markup).toContain('Reemplazar la convocatoria actual')
  expect(render('1. Juan')).not.toContain('Reemplazar la convocatoria actual')
})

it('shows reserves as ignored but switchable', () => {
  const markup = render('1. Juan\nSuplentes\n1. Nicolás')
  expect(markup).toContain('Suplente')
  expect(markup).toMatch(/<li class="summary-ignored"><b>1<\/b> ignorado/)
  expect(markup).toContain('aria-label="Qué hacer con Nicolás"')
})
