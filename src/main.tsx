import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { resolvePublicRoute } from './lib/publicRoutes'
import { DeleteAccountPage, PrivacyPage } from './views/LegalPages'
import OfflineBanner from './views/OfflineBanner'
import { publicMatchToken } from './lib/publicMatchRoute'
// Self-hosted brand fonts: the production CSP only allows same-origin fonts and styles.
import '@fontsource/manrope/500.css'
import '@fontsource/manrope/600.css'
import '@fontsource/manrope/700.css'
import '@fontsource/manrope/800.css'
import '@fontsource/archivo-black/400.css'
import '@fontsource/dm-mono/400.css'
import '@fontsource/dm-mono/500.css'
import './app.css'

if (window.isSecureContext && 'serviceWorker' in navigator) {
  const register = () => {
    // Installation is optional and must not delay or break the application.
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

// /partido/<token> is the login-free public match page; it never mounts the private app.
const PublicMatchPage = lazy(() => import('./views/PublicMatchPage'))
const publicToken = publicMatchToken(window.location.pathname)
const publicRoute = resolvePublicRoute(window.location.pathname)
const page = publicToken !== null
  ? <Suspense fallback={null}><PublicMatchPage token={publicToken} /></Suspense>
  : publicRoute === 'privacy' ? <PrivacyPage /> : publicRoute === 'delete-account' ? <DeleteAccountPage /> : <App />

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <OfflineBanner />
    {page}
  </StrictMode>,
)
