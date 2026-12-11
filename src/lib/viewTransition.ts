/** View Transitions for tab changes and the teams reveal, with a plain update as the fallback. */
type StartViewTransition = (callback: () => void) => unknown

export type ViewTransitionEnv = {
  start?: StartViewTransition
  reducedMotion: boolean
  /** Runs the update synchronously inside the transition callback (React's `flushSync`). */
  flush?: (run: () => void) => void
}

const reducedMotionQuery = '(prefers-reduced-motion: reduce)'

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.(reducedMotionQuery).matches ?? false)
}

function browserEnv(flush?: ViewTransitionEnv['flush']): ViewTransitionEnv {
  const doc = typeof document === 'undefined' ? undefined : (document as Document & { startViewTransition?: StartViewTransition })
  return { start: doc?.startViewTransition?.bind(doc), reducedMotion: prefersReducedMotion(), flush }
}

/**
 * Runs `update` inside `document.startViewTransition` when the browser supports it and motion is allowed;
 * otherwise updates directly. The browser snapshots the old DOM, runs the callback, then snapshots the new one,
 * so the React state update must commit synchronously inside it: pass `flush` (flushSync).
 */
export function runViewTransition(update: () => void, env: ViewTransitionEnv = browserEnv()): void {
  if (!env.start || env.reducedMotion) { update(); return }
  const commit = () => { if (env.flush) env.flush(update); else update() }
  let started = false
  try {
    env.start(() => { started = true; commit() })
  } catch {
    if (!started) update()
  }
}

/** Returns a `runViewTransition` bound to the browser and to the given synchronous flush. */
export function createViewTransition(flush: ViewTransitionEnv['flush']) {
  return (update: () => void) => runViewTransition(update, browserEnv(flush))
}

/** Scroll behaviour for "scroll to top": smooth, or immediate under reduced motion. */
export function scrollTopBehavior(reducedMotion: boolean): 'smooth' | 'instant' {
  return reducedMotion ? 'instant' : 'smooth'
}
