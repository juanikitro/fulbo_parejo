import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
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

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
