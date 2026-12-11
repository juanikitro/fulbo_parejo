import { describe, expect, it } from 'vitest'
import { ACTION_WIDTH, OPEN_DISTANCE, createRowSwipe } from './rowSwipe'

const swipe = (options: Partial<Parameters<typeof createRowSwipe>[0]> = {}) =>
  createRowSwipe({ width: 360, canStart: true, canEnd: true, ...options })

describe('createRowSwipe', () => {
  it('lets the page scroll when the first movement is vertical', () => {
    const row = swipe()
    row.start(100, 100)
    expect(row.move(104, 120).lock).toBe('vertical')
    // the lock holds even if the finger later drifts sideways
    expect(row.move(220, 130)).toEqual({ lock: 'vertical', offset: 0 })
    expect(row.end()).toBe('keep')
  })

  it('stays pending below the slop and reports keep', () => {
    const row = swipe()
    row.start(100, 100)
    expect(row.move(103, 102).lock).toBe('pending')
    expect(row.end()).toBe('keep')
  })

  it('follows the finger once the movement is horizontal', () => {
    const row = swipe()
    row.start(200, 100)
    expect(row.move(170, 102)).toEqual({ lock: 'horizontal', offset: -30 })
    expect(row.move(150, 110).offset).toBe(-50)
  })

  it('snaps open on the destructive side after a partial swipe left', () => {
    const row = swipe()
    row.start(300, 100)
    row.move(300 - OPEN_DISTANCE - 4, 101)
    expect(row.end()).toBe('open-end')
  })

  it('snaps open on the edit side after a partial swipe right', () => {
    const row = swipe()
    row.start(50, 100)
    row.move(50 + OPEN_DISTANCE + 4, 101)
    expect(row.end()).toBe('open-start')
  })

  it('triggers the action on a full swipe past 60% of the width', () => {
    const left = swipe()
    left.start(340, 100)
    left.move(340 - 230, 101)
    expect(left.end()).toBe('trigger-end')
    const right = swipe()
    right.start(10, 100)
    right.move(10 + 230, 101)
    expect(right.end()).toBe('trigger-start')
  })

  it('snaps back below the open threshold', () => {
    const row = swipe()
    row.start(300, 100)
    row.move(300 - 40, 101)
    expect(row.end()).toBe('close')
  })

  it('never offers an action that is not allowed', () => {
    const noEnd = swipe({ canEnd: false })
    noEnd.start(300, 100)
    expect(noEnd.move(100, 101)).toEqual({ lock: 'horizontal', offset: 0 })
    expect(noEnd.end()).toBe('close')
    const noStart = swipe({ canStart: false })
    noStart.start(10, 100)
    noStart.move(300, 101)
    expect(noStart.end()).toBe('close')
  })

  it('clamps the offset to the row width', () => {
    const row = swipe({ width: 200 })
    row.start(190, 100)
    expect(row.move(-300, 101).offset).toBe(-200)
  })

  it('starts from the open position and can be closed by dragging back', () => {
    const open = swipe({ open: 'end' })
    open.start(200, 100)
    expect(open.move(190, 101).offset).toBe(-ACTION_WIDTH - 10)
    expect(open.end()).toBe('open-end')
    const closing = swipe({ open: 'end' })
    closing.start(200, 100)
    closing.move(260, 101)
    expect(closing.end()).toBe('close')
  })

  it('keeps an open row open on a tap without movement', () => {
    const row = swipe({ open: 'start' })
    row.start(200, 100)
    expect(row.end()).toBe('keep')
  })
})
