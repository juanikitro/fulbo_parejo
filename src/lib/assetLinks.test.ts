import { expect, it } from 'vitest'
import assetLinks from '../../public/.well-known/assetlinks.json?raw'

const PLACEHOLDER = 'REPLACE_WITH_PLAY_APP_SIGNING_SHA256_FINGERPRINT'
type Statement = { relation: string[]; target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] } }
const statements = JSON.parse(assetLinks) as Statement[]

it('declares one handle_all_urls statement for the Android package', () => {
  expect(statements).toHaveLength(1)
  expect(statements[0].relation).toEqual(['delegate_permission/common.handle_all_urls'])
  expect(statements[0].target.namespace).toBe('android_app')
  expect(statements[0].target.package_name).toBe('com.juanikitro.fulboparejo')
})

it('holds only the placeholder or well formed SHA-256 fingerprints', () => {
  const fingerprints = statements[0].target.sha256_cert_fingerprints
  expect(fingerprints.length).toBeGreaterThan(0)
  for (const value of fingerprints) expect(value === PLACEHOLDER || /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value), value).toBe(true)
})
