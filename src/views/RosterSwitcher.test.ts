import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import RosterSwitcher from './RosterSwitcher'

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
})
