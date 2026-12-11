#!/usr/bin/env node
// Writes public/.well-known/assetlinks.json from the SHA-256 fingerprints shown in
// Play Console > Test and release > App integrity > App signing (app signing key and
// upload key), or printed by `keytool -list -v`. Usage:
//   node infra/android/assetlinks.mjs <sha256> [<sha256> ...]
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export function normalizeFingerprint(value) {
  const hex = String(value).trim().replace(/^SHA-?256:\s*/i, '').replace(/[:\s]/g, '').toUpperCase()
  if (!/^[0-9A-F]{64}$/.test(hex)) throw new Error(`Not a SHA-256 certificate fingerprint: ${value}`)
  return hex.match(/../g).join(':')
}

export function buildAssetLinks(packageName, fingerprints) {
  const unique = [...new Set(fingerprints.map(normalizeFingerprint))]
  if (!unique.length) throw new Error('Pass at least one SHA-256 fingerprint.')
  return [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: unique },
  }]
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
  const { packageId } = JSON.parse(readFileSync(join(root, 'android', 'twa-manifest.json'), 'utf8'))
  const target = join(root, 'public', '.well-known', 'assetlinks.json')
  writeFileSync(target, JSON.stringify(buildAssetLinks(packageId, process.argv.slice(2)), null, 2) + '\n')
  console.log(`Wrote ${target}. Deploy the web, then check:\nhttps://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://fulboparejo.juanikitro.com&relation=delegate_permission/common.handle_all_urls`)
}
