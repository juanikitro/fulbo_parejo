import { describe, expect, it, vi } from 'vitest'
import { createWakeLock } from './wakeLock'

function fakeEnv(visible = true) {
  const sentinels: { released: boolean; release: ReturnType<typeof vi.fn> }[] = []
  const request = vi.fn(async () => {
    const sentinel = { released: false, release: vi.fn(async () => { sentinel.released = true }) }
    sentinels.push(sentinel)
    return sentinel
  })
  const doc = { visibilityState: visible ? 'visible' : 'hidden' }
  return { env: { wakeLock: { request }, document: doc }, request, sentinels, doc }
}

describe('createWakeLock', () => {
  it('requests a screen lock while active and visible, and releases on leave', async () => {
    const { env, request, sentinels } = fakeEnv()
    const lock = createWakeLock(env)
    await lock.setActive(true)
    expect(request).toHaveBeenCalledWith('screen')
    await lock.setActive(true)
    expect(request).toHaveBeenCalledOnce()
    await lock.setActive(false)
    expect(sentinels[0]!.release).toHaveBeenCalledOnce()
  })

  it('does not request while the document is hidden and re-acquires when it returns', async () => {
    const { env, request, doc, sentinels } = fakeEnv(false)
    const lock = createWakeLock(env)
    await lock.setActive(true)
    expect(request).not.toHaveBeenCalled()
    doc.visibilityState = 'visible'
    await lock.visibilityChanged()
    expect(request).toHaveBeenCalledOnce()
    // the browser drops the lock when the page hides
    sentinels[0]!.released = true
    doc.visibilityState = 'hidden'
    await lock.visibilityChanged()
    doc.visibilityState = 'visible'
    await lock.visibilityChanged()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('does not re-acquire after leaving', async () => {
    const { env, request, doc } = fakeEnv()
    const lock = createWakeLock(env)
    await lock.setActive(true)
    await lock.setActive(false)
    doc.visibilityState = 'visible'
    await lock.visibilityChanged()
    expect(request).toHaveBeenCalledOnce()
  })

  it('stays silent when unsupported or when the request is rejected', async () => {
    await expect(createWakeLock({ wakeLock: undefined, document: { visibilityState: 'visible' } }).setActive(true)).resolves.toBeUndefined()
    const lock = createWakeLock({ wakeLock: { request: async () => { throw new Error('NotAllowedError') } }, document: { visibilityState: 'visible' } })
    await expect(lock.setActive(true)).resolves.toBeUndefined()
    await expect(lock.setActive(false)).resolves.toBeUndefined()
  })
})
