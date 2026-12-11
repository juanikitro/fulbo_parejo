import { useEffect, useRef } from 'react'

/**
 * Back-gesture support. The Android back gesture (and the browser back button) fires `popstate`.
 * Every overlay (sheet, dialog) and every tab switch owns one history entry, so back closes the top
 * overlay first and then returns to the previous tab instead of leaving the app.
 *
 * Entries only carry `history.state`; the URL (path, query and hash) is never changed.
 */

export type HistoryLike = {
  readonly state: unknown
  pushState(state: unknown, unused: string): void
  go(delta: number): void
}

export type BackStackEnv = {
  history: HistoryLike
  addPopStateListener(listener: (event: { state: unknown }) => void): () => void
  /** Runs `flush` after the current synchronous work, so several releases collapse into one `history.go`. */
  defer(flush: () => void): void
}

/** Return `false` to keep the layer open: its history entry is restored. */
export type LayerHandler = () => void | false

const asRecord = (state: unknown): Record<string, unknown> => state !== null && typeof state === 'object' ? state as Record<string, unknown> : {}

export function createBackStack(env: BackStackEnv) {
  const layers: Array<{ onBack: LayerHandler }> = []
  const tabListeners = new Set<(state: unknown) => void>()
  let pendingRelease = 0
  let ignoredPops = 0
  let flushScheduled = false
  let stopListening: (() => void) | null = null

  const pushEntry = (extra: Record<string, unknown>) => env.history.pushState({ ...asRecord(env.history.state), ...extra }, '')

  const flush = () => {
    flushScheduled = false
    const count = pendingRelease
    pendingRelease = 0
    if (count > 0) { ignoredPops += 1; env.history.go(-count) }
  }

  const onPop = (event: { state: unknown }) => {
    if (ignoredPops > 0) { ignoredPops -= 1; return }
    const layer = layers.pop()
    if (layer) {
      if (layer.onBack() === false) { layers.push(layer); pushEntry({ fpLayer: layers.length }) }
      return
    }
    tabListeners.forEach((listener) => listener(event.state))
  }

  const listen = () => { stopListening ??= env.addPopStateListener(onPop) }

  return {
    /** Registers an overlay. Returns the release function to call when the overlay closes by itself. */
    pushLayer(onBack: LayerHandler): () => void {
      listen()
      // A release that has not flushed yet still owns its history entry: reuse it (React strict mode remounts).
      if (pendingRelease > 0) pendingRelease -= 1
      else pushEntry({ fpLayer: layers.length + 1 })
      const layer = { onBack }
      layers.push(layer)
      return () => {
        const index = layers.indexOf(layer)
        if (index < 0) return // already closed by the back gesture
        layers.splice(index, 1)
        pendingRelease += 1
        if (!flushScheduled) { flushScheduled = true; env.defer(flush) }
      }
    },
    /** Records a tab switch so back returns to the previous tab. */
    pushTab(tab: string) { listen(); pushEntry({ fpTab: tab }) },
    /** Called when back lands on an entry with no overlay left to close. */
    onTabPop(listener: (state: unknown) => void): () => void {
      listen()
      tabListeners.add(listener)
      return () => { tabListeners.delete(listener) }
    },
    get depth() { return layers.length },
  }
}

export type BackStack = ReturnType<typeof createBackStack>

let browserStack: BackStack | null = null

/** The shared stack bound to `window`. Only call it from effects and event handlers (never during render). */
export function browserBackStack(): BackStack {
  browserStack ??= createBackStack({
    history: window.history,
    addPopStateListener: (listener) => {
      const handler = (event: PopStateEvent) => listener({ state: event.state })
      window.addEventListener('popstate', handler)
      return () => window.removeEventListener('popstate', handler)
    },
    defer: (flush) => queueMicrotask(flush),
  })
  return browserStack
}

/** While `active`, the back gesture calls `onBack` (which must close the overlay) instead of leaving the screen. */
export function useBackLayer(onBack: LayerHandler, active = true) {
  const latest = useRef(onBack)
  useEffect(() => { latest.current = onBack })
  useEffect(() => active ? browserBackStack().pushLayer(() => latest.current()) : undefined, [active])
}

/** Opens a native `<dialog>` as a modal and ties it to the back gesture until it closes by any route. */
export function openModalDialog(element: HTMLDialogElement) {
  element.showModal()
  const release = browserBackStack().pushLayer(() => { element.close() })
  element.addEventListener('close', release, { once: true })
}

/** Tab navigation backed by history entries. `navigate` pushes an entry; back restores the previous tab. */
export function useTabHistory<T extends string>(tab: T, setTab: (tab: T) => void, isTab: (value: unknown) => value is T, fallback: T) {
  const latest = useRef({ setTab, isTab, fallback })
  useEffect(() => { latest.current = { setTab, isTab, fallback } })
  useEffect(() => browserBackStack().onTabPop((state) => {
    const stored = asRecord(state).fpTab
    latest.current.setTab(latest.current.isTab(stored) ? stored : latest.current.fallback)
  }), [])
  return (next: T) => {
    if (next === tab) return
    browserBackStack().pushTab(next)
    setTab(next)
  }
}
