import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLongPress, LONG_PRESS_DELAY, LONG_PRESS_TOLERANCE } from './longPress'

describe('createLongPress', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('fires once after the delay with the press point', () => {
    const onLongPress = vi.fn()
    const press = createLongPress({ onLongPress })
    press.start(10, 20)
    vi.advanceTimersByTime(LONG_PRESS_DELAY - 1)
    expect(onLongPress).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onLongPress).toHaveBeenCalledOnce()
    expect(onLongPress).toHaveBeenCalledWith({ x: 10, y: 20 })
    expect(press.fired).toBe(true)
    expect(press.end()).toBe('long')
  })

  it('a quick tap does not fire', () => {
    const onLongPress = vi.fn()
    const press = createLongPress({ onLongPress })
    press.start(0, 0)
    vi.advanceTimersByTime(100)
    expect(press.end()).toBe('tap')
    vi.advanceTimersByTime(1000)
    expect(onLongPress).not.toHaveBeenCalled()
  })

  it('moving past the tolerance cancels it, small jitter does not', () => {
    const onLongPress = vi.fn()
    const press = createLongPress({ onLongPress })
    press.start(0, 0)
    expect(press.move(LONG_PRESS_TOLERANCE, 0)).toBe(false)
    vi.advanceTimersByTime(LONG_PRESS_DELAY)
    expect(onLongPress).toHaveBeenCalledOnce()

    const scrolled = createLongPress({ onLongPress })
    scrolled.start(0, 0)
    expect(scrolled.move(0, LONG_PRESS_TOLERANCE + 1)).toBe(true)
    vi.advanceTimersByTime(LONG_PRESS_DELAY * 2)
    expect(onLongPress).toHaveBeenCalledOnce()
    expect(scrolled.end()).toBe('cancelled')
  })

  it('cancel stops a pending press and start rearms it', () => {
    const onLongPress = vi.fn()
    const press = createLongPress({ onLongPress, delay: 200 })
    press.start(0, 0)
    press.cancel()
    vi.advanceTimersByTime(500)
    expect(onLongPress).not.toHaveBeenCalled()
    press.start(5, 5)
    vi.advanceTimersByTime(200)
    expect(onLongPress).toHaveBeenCalledWith({ x: 5, y: 5 })
    expect(press.end()).toBe('long')
    expect(press.end()).toBe('tap')
  })
})
