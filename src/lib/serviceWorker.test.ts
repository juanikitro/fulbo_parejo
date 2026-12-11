import { beforeEach, expect, it } from 'vitest'
import source from '../../public/sw.js?raw'
import { BYPASS_PREFIXES, classifyRequest } from './swRoutes'

const ORIGIN = 'https://fulbo.example'

type Listener = (event: any) => void
class FakeCache {
  store = new Map<string, FakeResponse>()
  async put(key: any, res: FakeResponse) { this.store.set(new URL(typeof key === 'string' ? key : key.url, ORIGIN).href, res) }
  async match(key: any) { return this.store.get(new URL(typeof key === 'string' ? key : key.url, ORIGIN).href) ?? this.store.get(typeof key === 'string' ? key : key.url) }
  async add(key: string) { this.store.set(new URL(key, ORIGIN).href, await network(key)) }
  async addAll(keys: string[]) { for (const key of keys) await this.add(key) }
  async keys() { return [...this.store.keys()] }
}
class FakeResponse {
  type = 'basic'
  constructor(public body: string, public status = 200, public contentType = 'application/javascript') {}
  headers = { get: (name: string) => (name.toLowerCase() === 'content-type' ? this.contentType : null) }
  get ok() { return this.status >= 200 && this.status < 300 }
  clone() { return new FakeResponse(this.body, this.status, this.contentType) }
}

let online = true
let fetched: string[] = []
let caches: Map<string, FakeCache>
let listeners: Record<string, Listener>
let skipped = false
let claimed = false
let shown: Array<{ title: string; options: any }> = []
let openedUrls: string[] = []
let windowClients: any[] = []
async function network(input: any): Promise<FakeResponse> {
  const url = new URL(typeof input === 'string' ? input : input.url, ORIGIN).href
  fetched.push(url)
  if (!online) throw new TypeError('offline')
  if (url.includes('/assets/missing')) return new FakeResponse('<!doctype html>', 200, 'text/html; charset=utf-8')
  const path = new URL(url).pathname
  const isPage = path === '/' || path.endsWith('.html') || !path.split('/').pop()!.includes('.')
  return new FakeResponse(`net:${url}`, 200, isPage ? 'text/html; charset=utf-8' : path.endsWith('.png') ? 'image/png' : 'application/javascript')
}

beforeEach(() => {
  online = true
  fetched = []
  skipped = false
  claimed = false
  shown = []
  openedUrls = []
  windowClients = []
  caches = new Map()
  listeners = {}
  const cacheStorage = {
    open: async (name: string) => { if (!caches.has(name)) caches.set(name, new FakeCache()); return caches.get(name)! },
    keys: async () => [...caches.keys()],
    delete: async (name: string) => caches.delete(name),
    match: async (key: any) => { for (const cache of caches.values()) { const hit = await cache.match(key); if (hit) return hit } return undefined },
  }
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Listener) => { listeners[type] = fn },
    skipWaiting: () => { skipped = true; return Promise.resolve() },
    registration: { showNotification: async (title: string, options: any) => { shown.push({ title, options }) } },
    clients: {
      claim: () => { claimed = true; return Promise.resolve() },
      matchAll: async () => windowClients,
      openWindow: async (url: string) => { openedUrls.push(url) },
    },
  }
  new Function('self', 'caches', 'fetch', source)(self, cacheStorage, network)
})

async function run(type: string, event: Record<string, unknown> = {}) {
  let pending: Promise<unknown> = Promise.resolve()
  listeners[type]({ ...event, waitUntil: (p: Promise<unknown>) => { pending = p } })
  await pending
}
async function request(path: string, extra: Record<string, unknown> = {}) {
  const req = { url: ORIGIN + path, method: 'GET', mode: 'cors', headers: { has: () => false }, ...extra }
  let responded: Promise<any> | undefined
  listeners.fetch({ request: req, respondWith: (p: Promise<any>) => { responded = p }, waitUntil: (p: Promise<unknown>) => p })
  return responded ? { handled: true, response: await responded } : { handled: false, response: undefined }
}

it('precaches the app shell on install and activates immediately', async () => {
  await run('install')
  expect(skipped).toBe(true)
  const keys = [...caches.values()].flatMap((cache) => [...cache.store.keys()])
  for (const path of ['/', '/index.html', '/manifest.webmanifest', '/theme-bootstrap.js', '/pwa-icon-192.png']) expect(keys).toContain(ORIGIN + path)
  await run('activate')
  expect(claimed).toBe(true)
})

it('deletes caches from older versions on activate', async () => {
  await run('install')
  const current = [...caches.keys()][0]
  caches.set('fulbo-shell-old', new FakeCache())
  await run('activate')
  expect([...caches.keys()]).toEqual([current])
})

it('serves hashed assets cache-first once seen', async () => {
  await request('/assets/index-abc.js').then((r) => r.response)
  const before = fetched.length
  online = false
  const result = await request('/assets/index-abc.js')
  expect(result.response.body).toBe(`net:${ORIGIN}/assets/index-abc.js`)
  expect(fetched.length).toBe(before)
})

it('does not cache the HTML fallback the server returns for a missing asset', async () => {
  await request('/assets/missing-old.js')
  const keys = [...caches.values()].flatMap((cache) => [...cache.store.keys()])
  expect(keys).not.toContain(`${ORIGIN}/assets/missing-old.js`)
})

it('keeps the HTML shell when a non-HTML file is opened as a page', async () => {
  await run('install')
  await request('/pwa-icon-512.png', { mode: 'navigate' })
  online = false
  const result = await request('/partido', { mode: 'navigate' })
  expect(result.response.contentType).toContain('text/html')
})

it('falls back to the cached app shell when a navigation fails offline', async () => {
  await run('install')
  online = false
  const result = await request('/privacidad', { mode: 'navigate' })
  expect(result.handled).toBe(true)
  expect(result.response.body).toBe(`net:${ORIGIN}/index.html`)
})

it('goes to the network first for navigations when online', async () => {
  await run('install')
  fetched = []
  const result = await request('/', { mode: 'navigate' })
  expect(result.response.body).toBe(`net:${ORIGIN}/`)
  expect(fetched).toEqual([`${ORIGIN}/`])
})

it('never intercepts API, auth, cross-origin, non-GET or credentialed requests', async () => {
  await run('install')
  const cases: Array<[string, Record<string, unknown>]> = [
    ['/rest/v1/players', {}],
    ['/auth/v1/callback', { mode: 'navigate' }],
    ['/.well-known/assetlinks.json', {}],
    ['/assets/index-abc.js', { method: 'POST' }],
    ['/assets/index-abc.js', { headers: { has: (name: string) => name.toLowerCase() === 'authorization' } }],
  ]
  for (const [path, extra] of cases) expect((await request(path, extra)).handled, path).toBe(false)
  const cross = await request('/x', { url: 'https://api-fulboparejo.juanikitro.com/rest/v1/players' })
  expect(cross.handled).toBe(false)
})

it('keeps the worker exclusions in sync with src/lib/swRoutes.ts', () => {
  for (const prefix of BYPASS_PREFIXES) expect(source).toContain(`'${prefix}'`)
  for (const path of ['/assets/a.js', '/privacidad', '/rest/x', '/']) {
    for (const mode of ['cors', 'navigate']) {
      const info = { url: ORIGIN + path, method: 'GET', mode, origin: ORIGIN }
      expect(['asset', 'navigate', 'bypass']).toContain(classifyRequest(info))
    }
  }
})

const pushEvent = (data: unknown) => ({ data: data === undefined ? null : { json: () => { if (typeof data === 'string') return JSON.parse(data); return data } } })

it('shows the notification sent by the server', async () => {
  await run('push', pushEvent({ title: 'Resultado cargado', body: 'Ganaste 5-3', url: '/#/mi-ficha', tag: 'result-1' }))
  expect(shown).toHaveLength(1)
  expect(shown[0].title).toBe('Resultado cargado')
  expect(shown[0].options).toMatchObject({ body: 'Ganaste 5-3', tag: 'result-1', icon: '/pwa-icon-192.png', badge: '/pwa-icon-192.png', lang: 'es', data: { url: '/#/mi-ficha' } })
})

it('falls back to a generic notification when the payload is missing or invalid', async () => {
  for (const data of [undefined, '{not json', 42, { title: 7, body: {} }]) {
    shown = []
    await run('push', pushEvent(data))
    expect(shown[0].title, String(data)).toBe('Fulbo Parejo')
    expect(shown[0].options.body).toBe('Tenés una novedad.')
    expect(shown[0].options.data.url).toBe('/')
  }
})

it('truncates oversized text', async () => {
  await run('push', pushEvent({ title: 'T'.repeat(500), body: 'B'.repeat(2000) }))
  expect(shown[0].title.length).toBeLessThanOrEqual(100)
  expect(shown[0].options.body.length).toBeLessThanOrEqual(300)
})

it('only keeps same-origin relative paths as the notification target', async () => {
  for (const url of ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/\\evil.example', 5, 'mi-ficha', '/\t/evil.example', '/\n/evil.example', '/\r/evil.example', ' /x']) {
    shown = []
    await run('push', pushEvent({ title: 'x', body: 'y', url }))
    expect(shown[0].options.data.url, String(url)).toBe('/')
  }
})

it('focuses and navigates an existing window when the notification is clicked', async () => {
  const calls: string[] = []
  windowClients = [
    { url: 'https://other.example/', focus: async () => { calls.push('other') } },
    { url: ORIGIN + '/', focus: async () => { calls.push('focus') }, navigate: async (u: string) => { calls.push('navigate:' + u) } },
  ]
  let closed = false
  await run('notificationclick', { notification: { data: { url: '/#/mi-ficha' }, close: () => { closed = true } } })
  expect(closed).toBe(true)
  expect(calls).toEqual(['navigate:' + ORIGIN + '/#/mi-ficha', 'focus'])
  expect(openedUrls).toEqual([])
})

it('opens a window when no app window is open', async () => {
  await run('notificationclick', { notification: { data: { url: '/#/mi-ficha' }, close: () => undefined } })
  expect(openedUrls).toEqual(['/#/mi-ficha'])
  await run('notificationclick', { notification: { data: { url: 'https://evil.example' }, close: () => undefined } })
  expect(openedUrls[1]).toBe('/')
})
