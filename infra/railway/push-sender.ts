import postgres from 'npm:postgres@3.4.9'
// Namespace import: the CommonJS package has no default export under Deno.
import * as webpush from 'npm:web-push@4.0.0'
import { BATCH_SIZE, drainOnce, type ClaimedNotice, type DrainDeps } from '../../src/domain/pushDelivery.ts'
import { isAllowedPushEndpoint } from '../../src/domain/pushPolicy.ts'

const POLL_MS = 30_000
const PRUNE_MS = 60 * 60_000
const SEND_TIMEOUT_MS = 10_000

function required(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

// Only counts and error classes are logged: never endpoints, keys, payloads or user ids.
const log = (message: string, fields: Record<string, string | number> = {}) =>
  console.log(JSON.stringify({ at: new Date().toISOString(), message, ...fields }))

const databaseUrl = required('PUSH_DATABASE_URL')
if (new URL(databaseUrl).username !== 'fulbo_push_sender') {
  throw new Error('The dedicated push sender database identity is required')
}
const vapid = {
  subject: required('VAPID_SUBJECT'),
  publicKey: required('VAPID_PUBLIC_KEY'),
  privateKey: required('VAPID_PRIVATE_KEY'),
}
if (!/^(mailto:|https:\/\/)/.test(vapid.subject)) throw new Error('VAPID_SUBJECT must start with mailto: or https://')

const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

// Fail fast on malformed VAPID keys: build (never send) a request for a synthetic subscription.
async function validateVapid() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const p256dh = toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
  const auth = toBase64Url(crypto.getRandomValues(new Uint8Array(16)))
  try {
    webpush.generateRequestDetails(
      { endpoint: 'https://fcm.googleapis.com/fcm/send/startup-check', keys: { p256dh, auth } },
      'startup-check', { vapidDetails: vapid, TTL: 60 },
    )
  } catch {
    throw new Error('The VAPID configuration is invalid')
  }
}
await validateVapid()

const sql = postgres(databaseUrl, {
  max: 3, connect_timeout: 5, idle_timeout: 20,
  connection: { statement_timeout: 10000 },
  onnotice: () => undefined,
})

const deps: DrainDeps = {
  claim: async (limit) => {
    const rows = await sql<ClaimedNotice[]>`select * from fulbo_parejo.push_claim_batch(${limit}::integer)`
    return rows.map((row) => ({ ...row, created_at: String(row.created_at) }))
  },
  complete: async (outboxId, status, notBefore, error) => {
    await sql`select fulbo_parejo.push_complete(${outboxId}::uuid, ${status}, ${notBefore?.toISOString() ?? null}::timestamptz, ${error})`
  },
  recordDelivery: async (subscriptionId, result) => {
    await sql`select fulbo_parejo.push_record_delivery(${subscriptionId}::uuid, ${result})`
  },
  send: async (subscription, payload, options) => {
    // Re-check right before the request: the endpoint is user supplied (SSRF defense in depth).
    if (!isAllowedPushEndpoint(subscription.endpoint)) throw new Error('endpoint_not_allowed')
    const details = webpush.generateRequestDetails(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      JSON.stringify({ title: payload.title, body: payload.body, url: payload.url, tag: payload.tag }),
      { vapidDetails: vapid, TTL: 86400, urgency: 'normal', topic: options.topic },
    )
    const response = await fetch(details.endpoint, {
      method: details.method,
      headers: details.headers as Record<string, string>,
      body: details.body,
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
    void response.body?.cancel().catch(() => undefined)
    return response.status
  },
  log,
}

let draining = false
let again = false
let stopping = false
let current: Promise<void> = Promise.resolve()

async function drainAll() {
  // Never two drains at once: a wake-up during a drain only asks for one more pass.
  if (draining) { again = true; return }
  draining = true
  try {
    do {
      again = false
      let claimed = BATCH_SIZE
      while (claimed === BATCH_SIZE && !stopping) claimed = (await drainOnce(deps, new Date())).claimed
    } while (again && !stopping)
  } catch (error) {
    log('drain_error', { errorClass: error instanceof Error ? error.name : 'unknown' })
  } finally {
    draining = false
  }
}
// Keep the in-flight drain (not a wake-up that only set `again`) so shutdown waits for it.
const wake = () => { if (!draining) current = drainAll(); else again = true }

async function prune() {
  try {
    const [row] = await sql<{ pruned: number }[]>`select fulbo_parejo.push_prune() as pruned`
    log('prune', { pruned: row?.pruned ?? 0 })
  } catch (error) {
    log('prune_error', { errorClass: error instanceof Error ? error.name : 'unknown' })
  }
}

const poll = setInterval(wake, POLL_MS)
const pruneTimer = setInterval(() => void prune(), PRUNE_MS)
void sql.listen('fulbo_push', wake, wake).catch((error) =>
  log('listen_error', { errorClass: error instanceof Error ? error.name : 'unknown' }))
wake()
void prune()

const server = Deno.serve({ port: Number(Deno.env.get('PORT') ?? 8000) }, (request) => {
  const url = new URL(request.url)
  if (url.pathname === '/healthz' && request.method === 'GET') return new Response('ok')
  return new Response('not found', { status: 404 })
})

async function shutdown() {
  if (stopping) return
  stopping = true
  clearInterval(poll)
  clearInterval(pruneTimer)
  await server.shutdown()
  await current
  await sql.end({ timeout: 5 })
  Deno.exit(0)
}
Deno.addSignalListener('SIGTERM', () => void shutdown())
Deno.addSignalListener('SIGINT', () => void shutdown())
