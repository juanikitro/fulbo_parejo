// Pure delivery rules for the push sender. No Deno or Node APIs besides Intl.

export const MAX_ATTEMPTS = 5
export const RATE_LIMIT_PER_HOUR = 4
const DEFAULT_ZONE = 'America/Argentina/Buenos_Aires'
const ENDPOINT_PATTERN =
  /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)\/[!-~]+$/

/** Mirrors the SQL endpoint rule; the sender re-checks it before every request (SSRF defense in depth). */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  return typeof endpoint === 'string' && endpoint.length >= 20 && endpoint.length <= 1024 && ENDPOINT_PATTERN.test(endpoint)
}

export type PushSubscriptionRow = { id: string; endpoint: string; p256dh: string; auth: string }
export type PushNotice = {
  attempts: number
  enabled: boolean
  quiet_start: number | null
  quiet_end: number | null
  time_zone: string
  sent_last_hour: number
  subscriptions: PushSubscriptionRow[]
}

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone)
  if (cached) return cached
  let created: Intl.DateTimeFormat
  try {
    created = new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' })
  } catch {
    return formatter(DEFAULT_ZONE)
  }
  formatters.set(timeZone, created)
  return created
}

function localClock(date: Date, timeZone: string) {
  let hour = 0
  let minute = 0
  for (const part of formatter(timeZone).formatToParts(date)) {
    if (part.type === 'hour') hour = Number(part.value) % 24
    if (part.type === 'minute') minute = Number(part.value)
  }
  return { hour, minute }
}

const hasRange = (start: number | null, end: number | null): start is number =>
  start !== null && end !== null && start !== end

export function isQuietTime(now: Date, quietStart: number | null, quietEnd: number | null, timeZone: string): boolean {
  if (!hasRange(quietStart, quietEnd) || quietEnd === null) return false
  const { hour } = localClock(now, timeZone)
  return quietStart < quietEnd ? hour >= quietStart && hour < quietEnd : hour >= quietStart || hour < quietEnd
}

/** The next instant whose local hour in the zone is `quietEnd`, minute 0. */
export function quietEndsAt(now: Date, quietStart: number | null, quietEnd: number | null, timeZone: string): Date {
  const target = quietEnd ?? 0
  const startMs = Math.floor(now.getTime() / 60_000) * 60_000
  for (let step = 1; step <= 25 * 60; step++) {
    const candidate = new Date(startMs + step * 60_000)
    const { hour, minute } = localClock(candidate, timeZone)
    if (hour === target && minute === 0) return candidate
  }
  return new Date(now.getTime() + 60 * 60_000)
}

export type DeliveryDecision =
  | { action: 'send' }
  | { action: 'skip'; reason: 'disabled' | 'no_devices' | 'rate_limited' }
  | { action: 'fail'; reason: 'too_many_attempts' }
  | { action: 'defer'; until: Date; reason: 'quiet_hours' }

export function decideDelivery(notice: PushNotice, now: Date): DeliveryDecision {
  if (!notice.enabled) return { action: 'skip', reason: 'disabled' }
  if (notice.subscriptions.length === 0) return { action: 'skip', reason: 'no_devices' }
  if (notice.attempts > MAX_ATTEMPTS) return { action: 'fail', reason: 'too_many_attempts' }
  // A late result notice is noise, so a full hourly budget skips instead of deferring.
  if (notice.sent_last_hour >= RATE_LIMIT_PER_HOUR) return { action: 'skip', reason: 'rate_limited' }
  if (isQuietTime(now, notice.quiet_start, notice.quiet_end, notice.time_zone)) {
    return { action: 'defer', reason: 'quiet_hours', until: quietEndsAt(now, notice.quiet_start, notice.quiet_end, notice.time_zone) }
  }
  return { action: 'send' }
}

export type PushResponseClass = 'ok' | 'gone' | 'retry' | 'error'

export function classifyPushResponse(status: number): PushResponseClass {
  if (status >= 200 && status < 300) return 'ok'
  if (status === 404 || status === 410) return 'gone'
  if (status === 429 || (status >= 500 && status < 600)) return 'retry'
  return 'error'
}

const RETRY_DELAYS_MS = [60_000, 300_000, 1_800_000, 7_200_000]
export const retryDelayMs = (attempts: number): number =>
  RETRY_DELAYS_MS[Math.min(Math.max(attempts, 1), RETRY_DELAYS_MS.length) - 1]
