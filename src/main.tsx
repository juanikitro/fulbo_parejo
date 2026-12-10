import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

if (window.isSecureContext && 'serviceWorker' in navigator) {
  const register = () => {
    // Installation is optional and must not delay or break the application.
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
