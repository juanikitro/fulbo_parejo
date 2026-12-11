import { describe, expect, it } from 'vitest'
import { createSwipeTracker, DISMISS_DISTANCE, EXPAND_DISTANCE } from './sheetGestures'

const drag = (samples: Array<[number, number]>) => {
  const tracker = createSwipeTracker()
  tracker.start(samples[0]![0], samples[0]![1])
  let offset = 0
  for (const [y, time] of samples.slice(1)) offset = tracker.move(y, time)
  return { offset, decision: tracker.end() }
}

describe('sheet swipe tracker', () => {
  it('follows the finger downwards and never above the rest position', () => {
    expect(drag([[100, 0], [140, 100]]).offset).toBe(40)
    expect(drag([[100, 0], [60, 100]]).offset).toBe(0)
  })

  it('dismisses after dragging past the distance threshold', () => {
    expect(drag([[0, 0], [DISMISS_DISTANCE, 1000]]).decision).toBe('dismiss')
  })

  it('snaps back after a short slow drag', () => {
    expect(drag([[0, 0], [40, 1000]]).decision).toBe('snap')
  })

  it('dismisses a short but fast flick', () => {
    expect(drag([[0, 0], [50, 50]]).decision).toBe('dismiss')
  })

  it('ignores a fast tap that barely moved', () => {
    expect(drag([[0, 0], [8, 5]]).decision).toBe('snap')
  })

  it('snaps back when the finger returns up before release', () => {
    expect(drag([[0, 0], [120, 100], [20, 1500]]).decision).toBe('snap')
  })
})

describe('sheet detents', () => {
  const dragWith = (detent: 'half' | 'full' | undefined, samples: Array<[number, number]>) => {
    const tracker = createSwipeTracker(detent)
    tracker.start(samples[0]![0], samples[0]![1])
    for (const [y, time] of samples.slice(1)) tracker.move(y, time)
    return tracker.end()
  }

  it('keeps the default behaviour when no detent is passed: dragging up only snaps back', () => {
    expect(dragWith(undefined, [[300, 0], [100, 100]])).toBe('snap')
    expect(dragWith('full', [[300, 0], [100, 100]])).toBe('snap')
    expect(dragWith(undefined, [[0, 0], [DISMISS_DISTANCE, 1000]])).toBe('dismiss')
  })

  it('expands a half sheet when dragged up past the distance', () => {
    expect(dragWith('half', [[300, 0], [300 - EXPAND_DISTANCE, 1000]])).toBe('expand')
  })

  it('expands a half sheet on a fast upward flick', () => {
    expect(dragWith('half', [[300, 0], [280, 30]])).toBe('expand')
  })

  it('snaps a half sheet back after a short slow upward drag', () => {
    expect(dragWith('half', [[300, 0], [290, 1000]])).toBe('snap')
  })

  it('still dismisses a half sheet dragged down past the threshold', () => {
    expect(dragWith('half', [[0, 0], [DISMISS_DISTANCE, 1000]])).toBe('dismiss')
  })
})
