import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import AccountDialog from './AccountDialog'
import type { PushEnv } from '../lib/pushNotifications'

const noop = () => undefined

it('offers sign-out, the privacy policy and account deletion in an accessible dialog', () => {
  const html = renderToStaticMarkup(<AccountDialog userId="user-a" busy={false} onClose={noop} onSignOut={noop} loadPreview={async () => []} onDelete={async () => undefined} />)
  expect(html).toContain('role="dialog"')
  expect(html).toContain('aria-modal="true"')
  expect(html).toContain('aria-labelledby="account-dialog-title"')
  expect(html).toContain('Cerrar sesión')
  expect(html).toContain('href="/privacidad"')
  expect(html).toContain('Borrar cuenta')
  expect(html).toContain('aria-label="Cerrar ventana de cuenta"')
})

it('disables every action while busy', () => {
  const html = renderToStaticMarkup(<AccountDialog userId="user-a" busy onClose={noop} onSignOut={noop} loadPreview={async () => []} onDelete={async () => undefined} />)
  expect(html).toContain('aria-busy="true"')
  expect(html.match(/<button[^>]*disabled=""/g)?.length).toBe(3)
})

it('does not prompt for notifications just by opening the dialog', () => {
  const requestPermission = vi.fn(async () => 'granted')
  const pushEnv: PushEnv = { vapidPublicKey: 'key', hasPushManager: true, serviceWorker: { ready: new Promise(() => undefined) }, notification: { permission: 'default', requestPermission }, rpc: async () => ({ error: null }) }
  renderToStaticMarkup(<AccountDialog userId="user-a" busy={false} onClose={noop} onSignOut={noop} loadPreview={async () => []} onDelete={async () => undefined} pushEnv={pushEnv} />)
  expect(requestPermission).not.toHaveBeenCalled()
})

it('keeps the notifications control hidden until support is known', () => {
  const html = renderToStaticMarkup(<AccountDialog userId="user-a" busy={false} onClose={noop} onSignOut={noop} loadPreview={async () => []} onDelete={async () => undefined} />)
  expect(html).not.toContain('Avisos en este dispositivo')
})
