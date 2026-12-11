import { describe, expect, it } from 'vitest'
import { createBackStack } from './backStack'

/** A tiny browser history: entries plus an index, where `go` fires popstate asynchronously like a real browser. */
function fakeBrowser() {
  const entries: unknown[] = [null]
  let index = 0
  const listeners = new Set<(event: { state: unknown }) => void>()
  const deferred: Array<() => void> = []
  const traversals: Array<() => void> = []
  const history = {
    get state() { return entries[index] },
    pushState(state: unknown) { entries.splice(index + 1); entries.push(state); index += 1 },
    go(delta: number) {
      traversals.push(() => { index = Math.max(0, Math.min(entries.length - 1, index + delta)); listeners.forEach((listener) => listener({ state: entries[index] })) })
    },
  }
  const stack = createBackStack({
    history,
    addPopStateListener: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    defer: (flush) => { deferred.push(flush) },
  })
  return {
    stack,
    get index() { return index },
    /** Runs the microtask-style flushes, then the browser's pending traversals. */
    settle() { while (deferred.length || traversals.length) { deferred.shift()?.(); traversals.shift()?.() } },
    back() { history.go(-1); this.settle() },
  }
}

describe('back stack', () => {
  it('closes the top overlay on back instead of leaving the page', () => {
    const browser = fakeBrowser()
    const closed: string[] = []
    browser.stack.pushLayer(() => { closed.push('sheet') })
    expect(browser.index).toBe(1)
    browser.back()
    expect(closed).toEqual(['sheet'])
    expect(browser.index).toBe(0)
  })

  it('closes nested overlays one per back, top first', () => {
    const browser = fakeBrowser()
    const closed: string[] = []
    browser.stack.pushLayer(() => { closed.push('detail') })
    browser.stack.pushLayer(() => { closed.push('confirm') })
    browser.back()
    expect(closed).toEqual(['confirm'])
    browser.back()
    expect(closed).toEqual(['confirm', 'detail'])
  })

  it('does not navigate back twice when an overlay closes by itself', () => {
    const browser = fakeBrowser()
    const tabs: unknown[] = []
    browser.stack.onTabPop((state) => tabs.push(state))
    browser.stack.pushTab('squad')
    const release = browser.stack.pushLayer(() => undefined)
    expect(browser.index).toBe(2)
    release() // closed with its own button
    browser.settle()
    expect(browser.index).toBe(1) // only the overlay entry was removed
    expect(tabs).toEqual([]) // and the tab was not told to change
    expect(browser.stack.depth).toBe(0)
  })

  it('collapses several overlays closing together into one traversal', () => {
    const browser = fakeBrowser()
    const releases = [browser.stack.pushLayer(() => undefined), browser.stack.pushLayer(() => undefined)]
    releases.forEach((release) => release())
    browser.settle()
    expect(browser.index).toBe(0)
  })

  it('reuses the entry when an overlay remounts straight away (strict mode)', () => {
    const browser = fakeBrowser()
    browser.stack.pushLayer(() => undefined)()
    browser.stack.pushLayer(() => undefined)
    browser.settle()
    expect(browser.index).toBe(1)
    expect(browser.stack.depth).toBe(1)
  })

  it('returns to the previous tab on back and keeps the overlay entries above it', () => {
    const browser = fakeBrowser()
    const tabs: unknown[] = []
    browser.stack.onTabPop((state) => tabs.push(state))
    browser.stack.pushTab('squad')
    browser.stack.pushTab('history')
    browser.back()
    expect(tabs).toEqual([{ fpTab: 'squad' }])
    browser.back()
    expect(tabs).toEqual([{ fpTab: 'squad' }, null])
  })

  it('restores the entry when a layer refuses to close', () => {
    const browser = fakeBrowser()
    let busy = true
    browser.stack.pushLayer(() => busy ? false : undefined)
    browser.back()
    expect(browser.stack.depth).toBe(1)
    expect(browser.index).toBe(1)
    busy = false
    browser.back()
    expect(browser.stack.depth).toBe(0)
  })

  it('keeps existing history state when pushing (no URL or state loss)', () => {
    const browser = fakeBrowser()
    browser.stack.pushTab('squad')
    browser.stack.pushLayer(() => undefined)
    expect(browser.stack.depth).toBe(1)
    browser.back()
    expect(browser.index).toBe(1)
  })
})
