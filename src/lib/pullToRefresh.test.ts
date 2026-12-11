import { describe, expect, it, vi } from 'vitest'
import { PULL_THRESHOLD, createPullTracker, createRefreshRunner } from './pullToRefresh'

describe('createPullTracker', () => {
  it('only pulls from the top of the page', () => {
    const pull = createPullTracker()
    pull.start(100, 100, 40)
    expect(pull.move(100, 260)).toEqual({ active: false, distance: 0 })
    expect(pull.end()).toBe('cancel')
  })

  it('ignores upward and horizontal movement', () => {
    const up = createPullTracker()
    up.start(100, 200, 0)
    expect(up.move(100, 150).active).toBe(false)
    expect(up.move(100, 400).active).toBe(false) // lock holds
    const side = createPullTracker()
    side.start(100, 200, 0)
    expect(side.move(160, 205).active).toBe(false)
    expect(side.end()).toBe('cancel')
  })

  it('applies resistance to the distance', () => {
    const pull = createPullTracker()
    pull.start(100, 100, 0)
    const { active, distance } = pull.move(100, 200)
    expect(active).toBe(true)
    expect(distance).toBeGreaterThan(0)
    expect(distance).toBeLessThan(100)
  })

  it('refreshes when released past the threshold', () => {
    const pull = createPullTracker()
    pull.start(100, 0, 0)
    pull.move(100, 400)
    expect(pull.end()).toBe('refresh')
  })

  it('cancels when released before the threshold', () => {
    const pull = createPullTracker()
    pull.start(100, 0, 0)
    pull.move(100, PULL_THRESHOLD - 10)
    expect(pull.end()).toBe('cancel')
  })

  it('caps the pull distance', () => {
    const pull = createPullTracker()
    pull.start(100, 0, 0)
    expect(pull.move(100, 5000).distance).toBeLessThanOrEqual(PULL_THRESHOLD * 2)
  })
})

describe('createRefreshRunner', () => {
  it('calls onRefresh once and reports busy until it resolves', async () => {
    let resolve!: () => void
    const onRefresh = vi.fn(() => new Promise<void>((r) => { resolve = r }))
    const states: boolean[] = []
    const runner = createRefreshRunner(() => onRefresh, (busy) => states.push(busy))
    const first = runner.run()
    void runner.run() // ignored while busy
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(states).toEqual([true])
    resolve()
    await first
    expect(states).toEqual([true, false])
  })

  it('ends the spinner when the refresh rejects', async () => {
    const states: boolean[] = []
    const runner = createRefreshRunner(() => () => Promise.reject(new Error('offline')), (busy) => states.push(busy))
    await expect(runner.run()).resolves.toBeUndefined()
    expect(states).toEqual([true, false])
  })

  it('does nothing without a refresh handler', async () => {
    const states: boolean[] = []
    const runner = createRefreshRunner(() => undefined, (busy) => states.push(busy))
    await runner.run()
    expect(states).toEqual([])
  })
})
