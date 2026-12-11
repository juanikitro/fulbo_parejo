import { useEffect, useRef, useState } from 'react'

/** Resisted pull distance (px) from which releasing refreshes. */
export const PULL_THRESHOLD = 70
/** The finger moves this much farther than the indicator. */
export const PULL_RESISTANCE = 0.5
const LOCK_SLOP = 8

/** Pure pull model: only a downward, vertical-first pull that starts at the top of the page counts. */
export function createPullTracker() {
  let startX = 0
  let startY = 0
  let lock: 'pending' | 'pull' | 'none' = 'none'
  let distance = 0
  return {
    start(x: number, y: number, scrollY: number) { startX = x; startY = y; distance = 0; lock = scrollY <= 0 ? 'pending' : 'none' },
    move(x: number, y: number): { active: boolean; distance: number } {
      const dx = x - startX
      const dy = y - startY
      if (lock === 'pending' && Math.max(Math.abs(dx), Math.abs(dy)) >= LOCK_SLOP) lock = dy > 0 && dy > Math.abs(dx) ? 'pull' : 'none'
      if (lock !== 'pull') return { active: false, distance: 0 }
      distance = Math.min(PULL_THRESHOLD * 2, Math.max(0, dy) * PULL_RESISTANCE)
      return { active: true, distance }
    },
    end(): 'refresh' | 'cancel' { return lock === 'pull' && distance >= PULL_THRESHOLD ? 'refresh' : 'cancel' },
  }
}

/** Runs the refresh once at a time and reports busy until it settles, also when it rejects. */
export function createRefreshRunner(getHandler: () => (() => Promise<void>) | undefined, setBusy: (busy: boolean) => void) {
  let busy = false
  return {
    async run(): Promise<void> {
      const handler = getHandler()
      if (!handler || busy) return
      busy = true
      setBusy(true)
      try { await handler() } catch { /* the caller reports its own errors */ } finally { busy = false; setBusy(false) }
    },
  }
}

export type PullStatus = 'idle' | 'pulling' | 'ready' | 'refreshing'
export type PullState = { status: PullStatus; distance: number }

const modal = '[role="dialog"], [aria-modal="true"], dialog'

/** Touch pull-to-refresh at the top of the page. Inactive (and no listeners) without `onRefresh`. */
export function usePullToRefresh(onRefresh?: () => Promise<void>): PullState {
  const [state, setState] = useState<PullState>({ status: 'idle', distance: 0 })
  const latest = useRef(onRefresh)
  useEffect(() => { latest.current = onRefresh })
  const enabled = Boolean(onRefresh)
  useEffect(() => {
    if (!enabled) return
    const tracker = createPullTracker()
    const runner = createRefreshRunner(() => latest.current, (busy) => setState(busy ? { status: 'refreshing', distance: PULL_THRESHOLD } : { status: 'idle', distance: 0 }))
    let tracking = false
    const start = (event: TouchEvent) => {
      const touch = event.touches[0]
      tracking = event.touches.length === 1 && !!touch && !(event.target instanceof Element && event.target.closest(modal))
      if (tracking) tracker.start(touch.clientX, touch.clientY, window.scrollY)
    }
    const move = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!tracking || !touch) return
      const { active, distance } = tracker.move(touch.clientX, touch.clientY)
      if (!active) { setState((current) => current.status === 'refreshing' || current.status === 'idle' ? current : { status: 'idle', distance: 0 }); return }
      setState((current) => current.status === 'refreshing' ? current : { status: distance >= PULL_THRESHOLD ? 'ready' : 'pulling', distance })
    }
    const end = () => {
      if (!tracking) return
      tracking = false
      if (tracker.end() === 'refresh') void runner.run()
      else setState((current) => current.status === 'refreshing' ? current : { status: 'idle', distance: 0 })
    }
    const cancel = () => { tracking = false; setState((current) => current.status === 'refreshing' ? current : { status: 'idle', distance: 0 }) }
    document.addEventListener('touchstart', start, { passive: true })
    document.addEventListener('touchmove', move, { passive: true })
    document.addEventListener('touchend', end)
    document.addEventListener('touchcancel', cancel)
    return () => {
      document.removeEventListener('touchstart', start)
      document.removeEventListener('touchmove', move)
      document.removeEventListener('touchend', end)
      document.removeEventListener('touchcancel', cancel)
    }
  }, [enabled])
  return state
}
