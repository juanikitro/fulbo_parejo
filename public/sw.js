// App shell offline support. Only static, same-origin files are cached; API, auth and
// cross-origin requests always go to the network. No roster or user data is stored here.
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
