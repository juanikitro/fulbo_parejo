import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import AccountDialog from './AccountDialog'

const noop = () => undefined

it('offers sign-out, the privacy policy and account deletion in an accessible dialog', () => {
  const html = renderToStaticMarkup(<AccountDialog busy={false} onClose={noop} onSignOut={noop} loadPreview={async () => []} onDelete={async () => undefined} />)
  expect(html).toContain('role="dialog"')
  expect(html).toContain('aria-modal="true"')
  expect(html).toContain('aria-labelledby="account-dialog-title"')
  expect(html).toContain('Cerrar sesión')
  expect(html).toContain('href="/privacidad"')
  expect(html).toContain('Borrar cuenta')
  expect(html).toContain('aria-label="Cerrar ventana de cuenta"')
})

it('disables every action while busy', () => {
  const html = renderToStaticMarkup(<AccountDialog busy onClose={noop} onSignOut={noop} loadPreview={async () => []} onDelete={async () => undefined} />)
  expect(html).toContain('aria-busy="true"')
  expect(html.match(/<button[^>]*disabled=""/g)?.length).toBe(3)
})
