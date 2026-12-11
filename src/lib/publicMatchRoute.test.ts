import { describe, expect, it } from 'vitest'
import { publicMatchToken, publicMatchUrl } from './publicMatchRoute'

const token = '0123456789abcdef0123456789abcdef'

describe('public match route', () => {
  it('recognises /partido/<token> with or without a trailing slash', () => {
    expect(publicMatchToken(`/partido/${token}`)).toBe(token)
    expect(publicMatchToken(`/partido/${token}/`)).toBe(token)
  })

  it('marks other /partido paths as public but tokenless, and leaves the app routes alone', () => {
    expect(publicMatchToken('/partido/123')).toBe('')
    expect(publicMatchToken(`/partido/${token.toUpperCase()}`)).toBe('')
    expect(publicMatchToken('/partido')).toBe('')
    expect(publicMatchToken('/')).toBeNull()
    expect(publicMatchToken('/partidos')).toBeNull()
    expect(publicMatchToken(`/x/partido/${token}`)).toBeNull()
  })

  it('builds the absolute share link from the site origin', () => {
    expect(publicMatchUrl('https://fulbo.example', token)).toBe(`https://fulbo.example/partido/${token}`)
  })
})
