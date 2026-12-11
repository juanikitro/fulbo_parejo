import { describe, expect, it, vi } from 'vitest'
import { haptic, hapticPatterns } from './haptics'

describe('haptic', () => {
  it('vibrates with the pattern of each kind', () => {
    const vibrate = vi.fn(() => true)
    haptic('tick', { vibrate, reducedMotion: () => false })
    haptic('success', { vibrate, reducedMotion: () => false })
    haptic('warning', { vibrate, reducedMotion: () => false })
    expect(vibrate.mock.calls).toEqual([[hapticPatterns.tick], [hapticPatterns.success], [hapticPatterns.warning]])
    expect(hapticPatterns.tick).toBeLessThanOrEqual(15)
  })

  it('does nothing when the device cannot vibrate', () => {
    expect(() => haptic('tick', { vibrate: undefined, reducedMotion: () => false })).not.toThrow()
  })

  it('does nothing under prefers-reduced-motion', () => {
    const vibrate = vi.fn(() => true)
    haptic('success', { vibrate, reducedMotion: () => true })
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('swallows vibration errors', () => {
    expect(() => haptic('tick', { vibrate: () => { throw new Error('blocked') }, reducedMotion: () => false })).not.toThrow()
  })

  it('is a no-op in a runtime without navigator', () => {
    expect(() => haptic('tick')).not.toThrow()
  })
})
