import { expect, it } from 'vitest'
import { classifyRequest, type SwRequestInfo } from './swRoutes'

const origin = 'https://fulbo.example'
const req = (path: string, extra: Partial<SwRequestInfo> = {}): SwRequestInfo => ({ url: origin + path, method: 'GET', mode: 'cors', origin, ...extra })

it('caches hashed build assets and fonts as assets', () => {
  expect(classifyRequest(req('/assets/index-abc123.js'))).toBe('asset')
  expect(classifyRequest(req('/assets/manrope-500-x.woff2'))).toBe('asset')
})

it('treats page navigations as navigate, including SPA and legal routes', () => {
  expect(classifyRequest(req('/', { mode: 'navigate' }))).toBe('navigate')
  expect(classifyRequest(req('/privacidad', { mode: 'navigate' }))).toBe('navigate')
  expect(classifyRequest(req('/borrar-cuenta', { mode: 'navigate' }))).toBe('navigate')
})

it('bypasses non-GET requests', () => {
  expect(classifyRequest(req('/assets/index-abc123.js', { method: 'POST' }))).toBe('bypass')
})

it('bypasses cross-origin requests such as the API and Google auth', () => {
  expect(classifyRequest({ ...req('/rest/v1/players'), url: 'https://api-fulboparejo.juanikitro.com/rest/v1/players' })).toBe('bypass')
  expect(classifyRequest({ ...req('/'), url: 'https://accounts.google.com/o/oauth2/v2/auth', mode: 'navigate' })).toBe('bypass')
})

it('bypasses API, auth and well-known paths even on the same origin', () => {
  for (const path of ['/api/x', '/auth/v1/callback', '/auth', '/rest/v1/players', '/functions/v1/match-proposals', '/.well-known/assetlinks.json']) {
    expect(classifyRequest(req(path)), path).toBe('bypass')
    expect(classifyRequest(req(path, { mode: 'navigate' })), path).toBe('bypass')
  }
})

it('bypasses requests that carry credentials or ranges', () => {
  expect(classifyRequest(req('/assets/a.js', { hasAuthorization: true }))).toBe('bypass')
  expect(classifyRequest(req('/assets/a.js', { hasRange: true }))).toBe('bypass')
})

it('bypasses other same-origin subresources it does not own', () => {
  expect(classifyRequest(req('/some/data.json'))).toBe('bypass')
})
