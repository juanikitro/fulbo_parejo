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
    clients: { claim: () => { claimed = true; return Promise.resolve() } },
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
