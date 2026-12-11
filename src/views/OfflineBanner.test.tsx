import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { OfflineNotice, readOffline, subscribeConnectivity } from './OfflineBanner'

afterEach(() => vi.unstubAllGlobals())

function stubBrowser(onLine: boolean) {
  const target = new EventTarget()
  vi.stubGlobal('window', target)
  const nav = { onLine }
  vi.stubGlobal('navigator', nav)
  return { target, nav }
}

it('announces the offline state politely and keeps the live region mounted when online', () => {
  const offline = renderToStaticMarkup(<OfflineNotice offline />)
  expect(offline).toContain('role="status"')
  expect(offline).toContain('aria-live="polite"')
  expect(offline).toContain('Sin conexión')
  const online = renderToStaticMarkup(<OfflineNotice offline={false} />)
  expect(online).toContain('role="status"')
  expect(online).not.toContain('Sin conexión')
})

it('reads navigator.onLine and notifies on offline and online events', () => {
  const { target, nav } = stubBrowser(true)
  expect(readOffline()).toBe(false)
  const seen: boolean[] = []
  const unsubscribe = subscribeConnectivity(() => seen.push(readOffline()))
  nav.onLine = false
  target.dispatchEvent(new Event('offline'))
  nav.onLine = true
  target.dispatchEvent(new Event('online'))
  expect(seen).toEqual([true, false])
  unsubscribe()
  target.dispatchEvent(new Event('offline'))
  expect(seen).toHaveLength(2)
})
