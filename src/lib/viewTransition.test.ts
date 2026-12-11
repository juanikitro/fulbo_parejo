import { describe, expect, it, vi } from 'vitest'
import { runViewTransition, scrollTopBehavior } from './viewTransition'

describe('runViewTransition', () => {
  it('wraps the update in a view transition and flushes it inside the callback', () => {
    const order: string[] = []
    const start = vi.fn((callback: () => void) => { order.push('start'); callback() })
    runViewTransition(() => order.push('update'), { start, reducedMotion: false, flush: (run) => { order.push('flush'); run() } })
    expect(start).toHaveBeenCalledOnce()
    expect(order).toEqual(['start', 'flush', 'update'])
  })

  it('updates directly when the API is unsupported', () => {
    const update = vi.fn()
    const flush = vi.fn()
    runViewTransition(update, { start: undefined, reducedMotion: false, flush })
    expect(update).toHaveBeenCalledOnce()
    expect(flush).not.toHaveBeenCalled()
  })

  it('updates directly under reduced motion', () => {
    const update = vi.fn()
    const start = vi.fn()
    runViewTransition(update, { start, reducedMotion: true })
    expect(update).toHaveBeenCalledOnce()
    expect(start).not.toHaveBeenCalled()
  })

  it('falls back to a direct update when starting the transition throws', () => {
    const update = vi.fn()
    runViewTransition(update, { start: () => { throw new Error('nope') }, reducedMotion: false })
    expect(update).toHaveBeenCalledOnce()
  })
})

describe('scrollTopBehavior', () => {
  it('scrolls smoothly unless motion is reduced', () => {
    expect(scrollTopBehavior(false)).toBe('smooth')
    expect(scrollTopBehavior(true)).toBe('instant')
  })
})
