import { useEffect } from 'react'

type Sentinel = { released?: boolean; release: () => Promise<void> }
type WakeLockEnv = {
  wakeLock?: { request: (type: 'screen') => Promise<Sentinel> }
  document: { visibilityState: string }
}

/** Keeps the screen on while wanted and visible. Feature-detected: failures and missing support are silent. */
export function createWakeLock(env: WakeLockEnv) {
  let wanted = false
  let sentinel: Sentinel | null = null
  let pending = false
  const acquire = async () => {
    if (!env.wakeLock || pending || (sentinel && !sentinel.released)) return
    pending = true
    try {
      const next = await env.wakeLock.request('screen')
      if (wanted && env.document.visibilityState === 'visible') sentinel = next
      else await next.release().catch(() => undefined)
    } catch { /* denied (battery saver, permissions policy): nothing to do */ }
    finally { pending = false }
  }
  const release = async () => {
    const current = sentinel
    sentinel = null
    try { await current?.release() } catch { /* already released */ }
  }
  return {
    async setActive(active: boolean) {
      wanted = active
      if (active && env.document.visibilityState === 'visible') await acquire()
      else if (!active) await release()
    },
    /** The browser drops the lock when the page hides: take it again when the page returns. */
    async visibilityChanged() {
      if (!wanted) return
      if (env.document.visibilityState === 'visible') await acquire()
      else if (sentinel?.released) sentinel = null
    },
  }
}

/** Screen wake lock for the lifetime of `active` (e.g. while the teams or pitch view is on screen). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
    const lock = createWakeLock({ wakeLock: navigator.wakeLock as WakeLockEnv['wakeLock'], document })
    const onVisibility = () => { void lock.visibilityChanged() }
    document.addEventListener('visibilitychange', onVisibility)
    void lock.setActive(true)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      void lock.setActive(false)
    }
  }, [active])
}
