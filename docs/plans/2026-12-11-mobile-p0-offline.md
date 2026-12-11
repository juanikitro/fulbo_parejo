# Mobile P0: offline app shell (item 4, rule 9)

## What changed
- `public/sw.js` now caches the app shell so the installed app and the TWA open without network.
- `src/views/OfflineBanner.tsx` (+ `offline.css`) shows a polite `role="status"` banner while offline: "Sin conexión. Podés ver la app, pero los cambios necesitan internet." It is mounted from `src/main.tsx`, so `App.tsx` is untouched.
- `src/lib/swRoutes.ts` holds the pure request classification (`asset | navigate | bypass`).

## Why
The TWA showed a browser error page without network. Writes stay online-only; offline means read-only shell.

## How it works
- Install: precaches `/`, `/index.html`, `/manifest.webmanifest`, `/theme-bootstrap.js` and the icons (each add is best effort). `skipWaiting` + `clients.claim` are kept.
- Assets: same-origin `/assets/*` (hashed Vite output, includes self-hosted fonts) and `.woff/.woff2` are cache-first, filled at runtime.
- Navigations: network-first; the fresh `index.html` replaces the cached shell on success; when the network fails the cached `/index.html` is served. This covers SPA routes including `/privacidad` and `/borrar-cuenta` (the web Caddy answers every path with `index.html`). A new deploy is picked up on the next online navigation.
- Cache name `fulbo-shell-v1`; bump it to drop old caches (activate deletes every other cache).
- Never intercepted (always network): non-GET, cross-origin (Supabase API `api-fulboparejo.juanikitro.com`, Google auth), requests with `Authorization` or `Range`, and same-origin `/api/`, `/auth*`, `/rest/`, `/functions/`, `/.well-known/` (assetlinks must 404 or serve as is). Anything else under the origin that is not an asset or a navigation is also left alone.
- The list is duplicated in `sw.js` (a worker cannot import modules) and `swRoutes.ts`; `serviceWorker.test.ts` loads `sw.js` in a fake worker scope and checks both.
- No roster, API or user data is cached (shared devices, account deletion).

## CSP
`infra/railway/Caddyfile.web` has no `worker-src`, so workers fall back to `script-src 'self'`; `/sw.js` is same-origin, so registration is allowed. Fetches inside the worker are same-origin (`connect-src 'self'`). No header change needed or made.

## Verification
- `npx vitest run`: 56 files, 294 tests pass (new: `swRoutes.test.ts`, `serviceWorker.test.ts`, `OfflineBanner.test.tsx`).
- `npm run build` and `node --check public/sw.js` pass.
- Not run: real browser with DevTools offline mode, and a physical TWA (listed in `docs/mobile-first.md` test plan).

## Limits
- Lazy chunks (views loaded on demand) work offline only if opened once online; first launch must be online.
- Offline the app still needs Supabase for data: the shell opens and the banner shows, but the roster cannot load (by design).
- Old hashed assets stay in `fulbo-shell-v1` until the cache name is bumped.
