import { describe, expect, it } from 'vitest'
import {
  MAX_ATTEMPTS, RATE_LIMIT_PER_HOUR, classifyPushResponse, decideDelivery, isAllowedPushEndpoint,
  isQuietTime, quietEndsAt, retryDelayMs, type PushNotice,
} from './pushPolicy'

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/ana-device-1',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
    'https://push.services.mozilla.com/wpush/v2/gAAAA',
    'https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB%2b',
    'https://web.push.apple.com/QGuQyavXutnMH',
  ])('accepts %s', (endpoint) => expect(isAllowedPushEndpoint(endpoint)).toBe(true))

  it.each([
    'http://fcm.googleapis.com/fcm/send/ana-device-1',
    'https://evil.example/fcm/send/xxxxxxxxxxxx',
    'https://fcm.googleapis.com.evil.example/xxxxxxxxxxxx',
    'https://fcm.googleapis.com@evil.example/xxxxxxxxxxxx',
    'https://fcm.googleapis.com:8443/xxxxxxxxxxxx',
    'https://fcm.googleapis.com/x y xxxxxxxxxxxxxx',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/xxxxxxxxxxxxxxxxxxxx',
    'https://fcm.googleapis.com/',
    `https://fcm.googleapis.com/${'a'.repeat(1010)}`,
    'https://UPPER.notify.windows.com/xxxxxxxxxxxxx',
  ])('rejects %s', (endpoint) => expect(isAllowedPushEndpoint(endpoint)).toBe(false))

  it('rejects non strings', () => expect(isAllowedPushEndpoint(undefined as unknown as string)).toBe(false))
})

const BA = 'America/Argentina/Buenos_Aires'
// 2026-12-11T01:30:00Z is 22:30 on the 10th in Buenos Aires (UTC-3).
const at = (iso: string) => new Date(iso)

describe('isQuietTime', () => {
  it('is never quiet without a range', () => expect(isQuietTime(at('2026-12-11T03:00:00Z'), null, null, BA)).toBe(false))
  it('wraps midnight with start inclusive and end exclusive', () => {
    expect(isQuietTime(at('2026-12-11T01:30:00Z'), 23, 8, BA)).toBe(false) // 22:30
    expect(isQuietTime(at('2026-12-11T02:00:00Z'), 23, 8, BA)).toBe(true) // 23:00
    expect(isQuietTime(at('2026-12-11T10:59:00Z'), 23, 8, BA)).toBe(true) // 07:59
    expect(isQuietTime(at('2026-12-11T11:00:00Z'), 23, 8, BA)).toBe(false) // 08:00
  })
  it('handles a same-day range', () => {
    expect(isQuietTime(at('2026-12-11T15:00:00Z'), 12, 14, BA)).toBe(true) // 12:00
    expect(isQuietTime(at('2026-12-11T17:00:00Z'), 12, 14, BA)).toBe(false) // 14:00
  })
  it('uses the account zone, with DST (Madrid is UTC+1 in winter, +2 in summer)', () => {
    expect(isQuietTime(at('2026-12-11T22:30:00Z'), 23, 8, 'Europe/Madrid')).toBe(true) // 23:30
    expect(isQuietTime(at('2026-07-11T21:30:00Z'), 23, 8, 'Europe/Madrid')).toBe(true) // 23:30 CEST
    expect(isQuietTime(at('2026-07-11T20:30:00Z'), 23, 8, 'Europe/Madrid')).toBe(false) // 22:30 CEST
  })
  it('falls back to Buenos Aires for an invalid zone', () => {
    expect(isQuietTime(at('2026-12-11T02:00:00Z'), 23, 8, 'Not/AZone')).toBe(true)
  })
})

describe('quietEndsAt', () => {
  it('returns the next local quiet end', () => {
    expect(quietEndsAt(at('2026-12-11T02:00:00Z'), 23, 8, BA).toISOString()).toBe('2026-12-11T11:00:00.000Z')
    expect(quietEndsAt(at('2026-12-11T09:15:00Z'), 23, 8, BA).toISOString()).toBe('2026-12-11T11:00:00.000Z')
  })
  it('is correct across DST zones', () => {
    expect(quietEndsAt(at('2026-12-11T22:30:00Z'), 23, 8, 'Europe/Madrid').toISOString()).toBe('2026-12-12T07:00:00.000Z')
    expect(quietEndsAt(at('2026-07-11T21:30:00Z'), 23, 8, 'Europe/Madrid').toISOString()).toBe('2026-07-12T06:00:00.000Z')
  })
})

const notice = (over: Partial<PushNotice> = {}): PushNotice => ({
  attempts: 1, enabled: true, quiet_start: null, quiet_end: null, time_zone: BA, sent_last_hour: 0,
  subscriptions: [{ id: 'a', endpoint: 'https://web.push.apple.com/xxxxxxxxxxxx', p256dh: 'p', auth: 'a' }],
  ...over,
})
const now = at('2026-12-11T15:00:00Z')

describe('decideDelivery', () => {
  it('sends by default', () => expect(decideDelivery(notice(), now)).toEqual({ action: 'send' }))
  it('skips disabled accounts first', () =>
    expect(decideDelivery(notice({ enabled: false, subscriptions: [], attempts: 99 }), now))
      .toEqual({ action: 'skip', reason: 'disabled' }))
  it('skips without devices', () =>
    expect(decideDelivery(notice({ subscriptions: [] }), now)).toEqual({ action: 'skip', reason: 'no_devices' }))
  it('fails after too many attempts', () => {
    expect(decideDelivery(notice({ attempts: MAX_ATTEMPTS }), now)).toEqual({ action: 'send' })
    expect(decideDelivery(notice({ attempts: MAX_ATTEMPTS + 1 }), now)).toEqual({ action: 'fail', reason: 'too_many_attempts' })
  })
  it('skips when rate limited', () =>
    expect(decideDelivery(notice({ sent_last_hour: RATE_LIMIT_PER_HOUR, quiet_start: 0, quiet_end: 23 }), now))
      .toEqual({ action: 'skip', reason: 'rate_limited' }))
  it('defers quiet hours until they end', () => {
    expect(decideDelivery(notice({ quiet_start: 11, quiet_end: 16 }), now))
      .toEqual({ action: 'defer', reason: 'quiet_hours', until: at('2026-12-11T19:00:00Z') })
  })
})

describe('constants and classification', () => {
  it('has the documented limits', () => {
    expect(MAX_ATTEMPTS).toBe(5)
    expect(RATE_LIMIT_PER_HOUR).toBe(4)
  })
  it.each([[201, 'ok'], [200, 'ok'], [404, 'gone'], [410, 'gone'], [429, 'retry'], [500, 'retry'], [503, 'retry'],
    [400, 'error'], [401, 'error'], [403, 'error'], [413, 'error'], [302, 'error']] as const)('status %i is %s', (status, kind) =>
    expect(classifyPushResponse(status)).toBe(kind))
  it('backs off 1 min, 5 min, 30 min, then 2 h', () => {
    expect([1, 2, 3, 4, 5, 9].map(retryDelayMs)).toEqual([60_000, 300_000, 1_800_000, 7_200_000, 7_200_000, 7_200_000])
  })
})
