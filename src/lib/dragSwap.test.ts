import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDragSwap, type DragItem } from './dragSwap'
import { LONG_PRESS_DELAY, LONG_PRESS_TOLERANCE } from './longPress'

const ana: DragItem = { id: 'ana', team: 'teamOne' }
const beto: DragItem = { id: 'beto', team: 'teamTwo' }
const carla: DragItem = { id: 'carla', team: 'teamOne' }
const locked: DragItem = { id: 'dani', team: 'teamTwo' }

function setup(resolve: DragItem | null = beto) {
  const state = { target: resolve as DragItem | null }
  const events = { onLift: vi.fn(), onTarget: vi.fn(), onDrop: vi.fn(), onCancel: vi.fn() }
  const drag = createDragSwap({ resolveTarget: () => state.target, isLocked: (item) => item.id === 'dani', ...events })
  return { drag, state, ...events }
}

describe('createDragSwap', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('lifts after the long press and swaps on drop over the other team', () => {
    const { drag, onLift, onTarget, onDrop } = setup()
    drag.press(ana, 0, 0)
    expect(drag.phase).toBe('pressing')
    vi.advanceTimersByTime(LONG_PRESS_DELAY)
    expect(drag.phase).toBe('lifted')
    expect(onLift).toHaveBeenCalledWith(ana)
    drag.move(40, 10)
    expect(onTarget).toHaveBeenLastCalledWith(beto)
    expect(drag.release(40, 10)).toBe('drop')
    expect(onDrop).toHaveBeenCalledWith(ana, beto)
    expect(drag.phase).toBe('idle')
  })

  it('a tap or an early release never lifts nor swaps', () => {
    const { drag, onLift, onDrop } = setup()
    drag.press(ana, 0, 0)
    vi.advanceTimersByTime(100)
    expect(drag.release(0, 0)).toBe('tap')
    vi.advanceTimersByTime(1000)
    expect(onLift).not.toHaveBeenCalled()
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('moving before the lift is a scroll: the press is abandoned', () => {
    const { drag, onLift } = setup()
    drag.press(ana, 0, 0)
    drag.move(0, LONG_PRESS_TOLERANCE + 5)
    expect(drag.phase).toBe('idle')
    vi.advanceTimersByTime(LONG_PRESS_DELAY * 2)
    expect(onLift).not.toHaveBeenCalled()
  })

  it('only highlights the other team, never a teammate or a pinned player', () => {
    const { drag, state, onTarget, onDrop } = setup(carla)
    drag.press(ana, 0, 0)
    vi.advanceTimersByTime(LONG_PRESS_DELAY)
    drag.move(5, 5)
    expect(onTarget).not.toHaveBeenCalled()
    state.target = locked
    drag.move(6, 6)
    expect(onTarget).not.toHaveBeenCalled()
    expect(drag.release(6, 6)).toBe('cancel')
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('reports target changes once and clears it when leaving', () => {
    const { drag, state, onTarget } = setup(beto)
    drag.press(ana, 0, 0)
    vi.advanceTimersByTime(LONG_PRESS_DELAY)
    drag.move(1, 1); drag.move(2, 2)
    state.target = null
    drag.move(3, 3)
    expect(onTarget.mock.calls).toEqual([[beto], [null]])
  })

  it('dropping outside a target or cancelling leaves the teams intact', () => {
    const { drag, state, onDrop, onCancel } = setup(null)
    drag.press(ana, 0, 0)
    vi.advanceTimersByTime(LONG_PRESS_DELAY)
    expect(drag.release(0, 0)).toBe('cancel')
    expect(onCancel).toHaveBeenCalledOnce()

    state.target = beto
    drag.press(ana, 0, 0)
    vi.advanceTimersByTime(LONG_PRESS_DELAY)
    drag.move(1, 1)
    drag.cancel()
    expect(onCancel).toHaveBeenCalledTimes(2)
    expect(drag.phase).toBe('idle')
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('does not start from a pinned player', () => {
    const { drag, onLift } = setup()
    drag.press(locked, 0, 0)
    expect(drag.phase).toBe('idle')
    vi.advanceTimersByTime(LONG_PRESS_DELAY)
    expect(onLift).not.toHaveBeenCalled()
  })
})
