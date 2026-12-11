import { expect, it } from 'vitest'
import { resolvePublicRoute } from './publicRoutes'

it('resolves the public legal routes', () => {
  expect(resolvePublicRoute('/privacidad')).toBe('privacy')
  expect(resolvePublicRoute('/borrar-cuenta')).toBe('delete-account')
})

it('tolerates trailing slashes', () => {
  expect(resolvePublicRoute('/privacidad/')).toBe('privacy')
  expect(resolvePublicRoute('/borrar-cuenta//')).toBe('delete-account')
})

it('leaves every other path to the app', () => {
  for (const path of ['/', '/admin', '/privacidad/x', '/PRIVACIDAD', '/constructor', '/__proto__']) expect(resolvePublicRoute(path)).toBeNull()
})
