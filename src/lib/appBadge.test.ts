import { describe, expect, it, vi } from 'vitest'
import { syncAppBadge } from './appBadge'

describe('syncAppBadge', () => {
  it('sets the badge while a match waits for its result', async () => {
    const nav = { setAppBadge: vi.fn().mockResolvedValue(undefined), clearAppBadge: vi.fn().mockResolvedValue(undefined) }
    await syncAppBadge(true, nav)
    expect(nav.setAppBadge).toHaveBeenCalledWith(1)
    expect(nav.clearAppBadge).not.toHaveBeenCalled()
  })

  it('clears the badge when nothing is pending', async () => {
    const nav = { setAppBadge: vi.fn(), clearAppBadge: vi.fn().mockResolvedValue(undefined) }
    await syncAppBadge(false, nav)
    expect(nav.clearAppBadge).toHaveBeenCalledOnce()
    expect(nav.setAppBadge).not.toHaveBeenCalled()
  })

  it('does nothing where the Badging API is missing', async () => {
    await expect(syncAppBadge(true, {})).resolves.toBeUndefined()
    await expect(syncAppBadge(true, undefined)).resolves.toBeUndefined()
  })

  it('fails silently when the browser rejects the call', async () => {
    const nav = { setAppBadge: vi.fn().mockRejectedValue(new Error('denied')), clearAppBadge: vi.fn(() => { throw new Error('boom') }) }
    await expect(syncAppBadge(true, nav)).resolves.toBeUndefined()
    await expect(syncAppBadge(false, nav)).resolves.toBeUndefined()
  })
})
