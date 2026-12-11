// Request classification for public/sw.js. The service worker keeps a copy of this logic
// (it cannot import modules); src/lib/serviceWorker.test.ts proves both behave the same.
export type SwRequestInfo = {
  url: string
  method: string
  mode: string
  origin: string
  hasAuthorization?: boolean
  hasRange?: boolean
}
export type SwRoute = 'asset' | 'navigate' | 'bypass'

// Same-origin paths that must always hit the network (API, auth, domain verification).
export const BYPASS_PREFIXES = ['/api/', '/auth', '/rest/', '/functions/', '/.well-known/']

export function classifyRequest(request: SwRequestInfo): SwRoute {
  if (request.method !== 'GET' || request.hasAuthorization || request.hasRange) return 'bypass'
  const url = new URL(request.url)
  if (url.origin !== request.origin) return 'bypass'
  const path = url.pathname
  if (BYPASS_PREFIXES.some((prefix) => path.startsWith(prefix))) return 'bypass'
  if (request.mode === 'navigate') return 'navigate'
  if (path.startsWith('/assets/') || /\.woff2?$/.test(path)) return 'asset'
  return 'bypass'
}
