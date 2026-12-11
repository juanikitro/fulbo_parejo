// App shell offline support. Only static, same-origin files are cached; API, auth and
// cross-origin requests always go to the network. No roster or user data is stored here.
// Also shows Web Push notifications ({title, body, url, tag} JSON from the push sender) and opens
// the app on click; the payload is untrusted, so text is length-capped and the url is same-origin only.
// Keep the routing rules in sync with src/lib/swRoutes.ts (serviceWorker.test.ts checks it).
const CACHE = 'fulbo-shell-v1'
const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/theme-bootstrap.js',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/pwa-icon-192.png',
  '/pwa-icon-512.png',
  '/pwa-icon-maskable-192.png',
  '/pwa-icon-maskable-512.png',
]
const BYPASS_PREFIXES = ['/api/', '/auth', '/rest/', '/functions/', '/.well-known/']

function classify(request) {
  if (request.method !== 'GET') return 'bypass'
  if (request.headers.has('authorization') || request.headers.has('range')) return 'bypass'
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return 'bypass'
  const path = url.pathname
  if (BYPASS_PREFIXES.some((prefix) => path.startsWith(prefix))) return 'bypass'
  if (request.mode === 'navigate') return 'navigate'
  if (path.startsWith('/assets/') || /\.woff2?$/.test(path)) return 'asset'
  return 'bypass'
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(SHELL.map((path) => cache.add(path).catch(() => undefined)))),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  )
})

async function cacheFirst(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  // Caddy answers unknown paths with index.html; never store that HTML under an asset URL.
  const isHtml = (response.headers.get('content-type') || '').includes('text/html')
  if (response.ok && response.type === 'basic' && !isHtml) await cache.put(request, response.clone())
  return response
}

async function networkFirstShell(request) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    // The server answers every SPA route with index.html, so keep the freshest copy as the shell.
    // Only an HTML page may become the shell: opening /manifest.webmanifest or an icon in a tab must not replace it.
    const isHtml = (response.headers.get('content-type') || '').includes('text/html')
    if (response.ok && response.type === 'basic' && !response.redirected && isHtml) await cache.put('/index.html', response.clone())
    return response
  } catch (error) {
    const shell = (await cache.match('/index.html')) || (await cache.match('/'))
    if (shell) return shell
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const route = classify(event.request)
  if (route === 'asset') event.respondWith(cacheFirst(event.request))
  else if (route === 'navigate') event.respondWith(networkFirstShell(event.request))
})

const DEFAULT_TITLE = 'Fulbo Parejo'
const DEFAULT_BODY = 'Tenés una novedad.'

function text(value, max) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : ''
}

// Only a relative path on this origin is allowed ("/x", never "//host", "/\host" or a scheme).
// Control characters and spaces are rejected too: URL parsing strips tabs/newlines, so "/\t/host"
// would otherwise become "//host". The parsed origin is checked as a last guard.
function safeUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\x00-\x20\x7f\\]/.test(value)) return '/'
  try {
    if (new URL(value, self.location.origin).origin !== self.location.origin) return '/'
  } catch { return '/' }
  return value
}

function parsePush(event) {
  let payload = null
  try { payload = event.data ? event.data.json() : null } catch { payload = null }
  if (!payload || typeof payload !== 'object') payload = {}
  return {
    title: text(payload.title, 100) || DEFAULT_TITLE,
    body: text(payload.body, 300) || DEFAULT_BODY,
    tag: text(payload.tag, 100) || undefined,
    url: safeUrl(payload.url),
  }
}

self.addEventListener('push', (event) => {
  const { title, body, tag, url } = parsePush(event)
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: '/pwa-icon-192.png',
      badge: '/pwa-icon-192.png',
      lang: 'es',
      data: { url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = safeUrl(event.notification.data && event.notification.data.url)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const existing = windows.find((client) => {
        try { return new URL(client.url).origin === self.location.origin } catch { return false }
      })
      if (!existing) return self.clients.openWindow(url)
      if (typeof existing.navigate === 'function') await existing.navigate(new URL(url, self.location.origin).href).catch(() => undefined)
      return existing.focus()
    }),
  )
})
