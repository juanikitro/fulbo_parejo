import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { DeleteAccountPage, PRIVACY_CONTACT_EMAIL, PRIVACY_LAST_UPDATED, PrivacyPage } from './LegalPages'

it('keeps the contact and update date in one place', () => {
  expect(PRIVACY_CONTACT_EMAIL).toBe('hola@mayofy.dev')
  expect(PRIVACY_LAST_UPDATED).toBe('11 de diciembre de 2026')
})

it('renders the privacy policy with contact, date, deletion link and a way back', () => {
  const markup = renderToStaticMarkup(<PrivacyPage />)
  expect(markup).toContain('<h1')
  expect(markup).toContain('Política de privacidad')
  expect(markup).toContain(PRIVACY_CONTACT_EMAIL)
  expect(markup).toContain(PRIVACY_LAST_UPDATED)
  expect(markup).toContain('href="/borrar-cuenta"')
  expect(markup).toContain('href="/"')
})

it('renders the deletion instructions with the in-app path and the email alternative', () => {
  const markup = renderToStaticMarkup(<DeleteAccountPage />)
  expect(markup).toContain('Borrar cuenta')
  expect(markup).toContain(`mailto:${PRIVACY_CONTACT_EMAIL}`)
  expect(markup).toContain('href="/privacidad"')
  expect(markup).toContain('href="/"')
})
