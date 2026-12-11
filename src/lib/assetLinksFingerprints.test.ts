import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ESM script without type declarations
import { buildAssetLinks, normalizeFingerprint } from '../../infra/android/assetlinks.mjs'

const appSigning = 'aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99:aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99'
const upload = 'AABBCCDDEEFF00112233445566778899AABBCCDDEEFF00112233445566778800'

describe('asset links fingerprints', () => {
  it('normalizes Play Console and keytool formats to uppercase colon-separated bytes', () => {
    expect(normalizeFingerprint(appSigning)).toBe('AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99')
    expect(normalizeFingerprint(` SHA256: ${upload} `)).toMatch(/^AA:BB:.*:88:00$/)
  })

  it('rejects anything that is not a SHA-256 fingerprint', () => {
    expect(() => normalizeFingerprint('AA:BB')).toThrow('SHA-256')
    expect(() => normalizeFingerprint('REPLACE_WITH_PLAY_APP_SIGNING_SHA256_FINGERPRINT')).toThrow('SHA-256')
  })

  it('builds the statement for the TWA package without duplicates', () => {
    const statements = buildAssetLinks('com.juanikitro.fulboparejo', [appSigning, appSigning.toUpperCase(), upload])
    expect(statements).toHaveLength(1)
    expect(statements[0].relation).toEqual(['delegate_permission/common.handle_all_urls'])
    expect(statements[0].target.package_name).toBe('com.juanikitro.fulboparejo')
    expect(statements[0].target.sha256_cert_fingerprints).toHaveLength(2)
  })

  it('requires at least one fingerprint', () => {
    expect(() => buildAssetLinks('com.juanikitro.fulboparejo', [])).toThrow()
  })
})
