import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import MatchGuestEditor from './MatchGuestEditor'

it('keeps existing guests accessible while the add form starts closed', () => {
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
  expect(markup).not.toContain('Invitados del partido</h3>')
  expect(markup).not.toContain('Solo para este partido')
  expect(markup).not.toContain('<form')
})

it('shows only the add trigger when there are no guests and the editor is closed', () => {
  const markup = renderToStaticMarkup(<MatchGuestEditor guests={[]} selected={new Set()}
    onAdd={() => {}} onToggle={() => {}} onRemove={() => {}} />)
  expect(markup).toContain('Añadir invitado')
  expect(markup).not.toContain('Invitados del partido</h3>')
  expect(markup).not.toContain('Solo para este partido')
  expect(markup).not.toContain('<form')
  expect(markup).not.toContain('Nombre del invitado')
})
