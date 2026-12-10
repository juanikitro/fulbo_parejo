import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import MatchGuestEditor from './MatchGuestEditor'

it('renders a labelled guest input and independently named selection and removal controls', () => {
  const markup = renderToStaticMarkup(<MatchGuestEditor
    guests={[{ kind: 'guest', id: 'guest:opaque', name: 'Luz', icon: '👤', color: '#d9d4bf' }]}
    selected={new Set(['guest:opaque'])}
    onAdd={() => {}}
    onToggle={() => {}}
    onRemove={() => {}}
  />)
  expect(markup).toContain('Añadir invitado')
  expect(markup).toContain('aria-pressed="true"')
  expect(markup).toContain('aria-label="Quitar a Luz de la convocatoria"')
  expect(markup).not.toContain('media operativa')
  expect(markup).not.toContain('Nombre del invitado')
})
