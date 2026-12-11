import { useSyncExternalStore } from 'react'
import './offline.css'

export const OFFLINE_MESSAGE = 'Sin conexión. Podés ver la app, pero los cambios necesitan internet.'

export function readOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

export function subscribeConnectivity(onChange: () => void): () => void {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

// The live region stays mounted so screen readers announce the text when it appears.
export function OfflineNotice({ offline }: { offline: boolean }) {
  return (
    <div role="status" aria-live="polite" className={offline ? 'offline-banner' : undefined}>
      {offline ? OFFLINE_MESSAGE : null}
    </div>
  )
}

export default function OfflineBanner() {
  const offline = useSyncExternalStore(subscribeConnectivity, readOffline, () => false)
  return <OfflineNotice offline={offline} />
}
