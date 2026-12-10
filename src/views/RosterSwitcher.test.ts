import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import RosterSwitcher, { RosterSwitchConfirm } from './RosterSwitcher'
import RosterNameEditor from './RosterNameEditor'

describe('RosterSwitcher', () => {
  it('names the active shared roster in the trigger', () => {
    const markup = renderToStaticMarkup(createElement(RosterSwitcher, {
      currentId: 'shared',
      rosters: [{ id: 'own', name: 'Mi plantel', ownerId: 'friend' }, { id: 'shared', name: 'Fútbol de los lunes', ownerId: 'owner' }],
      userId: 'friend',
      disabled: false,
      onSelect: () => undefined,
    }))

    expect(markup).toContain('Cambiar plantel. Actual: Fútbol de los lunes')
    expect(markup).toContain('aria-haspopup="dialog"')
  })

  it('offers a focused keep-editing action alongside explicit discard confirmation', () => {
    const markup = renderToStaticMarkup(createElement(RosterSwitchConfirm, {
      onCancel: () => undefined, onConfirm: () => undefined,
    }))
    expect(markup).toContain('role="alertdialog"')
    expect(markup).toContain('data-roster-initial-focus="true"')
    expect(markup).toContain('Seguir editando')
    expect(markup).toContain('Cambiar plantel')
  })

  it('starts first-roster onboarding without exposing the existing roster form as a modal', () => {
    const markup = renderToStaticMarkup(createElement(RosterNameEditor, {
      title: 'Tu primer plantel', inline: true, onSave: async () => undefined,
    }))
    expect(markup).toContain('<section')
    expect(markup).not.toContain('<dialog')
    expect(markup).toContain('Nombre del plantel')
    expect(markup).toContain('Guardar plantel')
  })
})
