import { describe, expect, it } from 'vitest'
import { BATCH_SIZE, drainOnce, type ClaimedNotice, type DrainDeps } from './pushDelivery'

const matchId = '123e4567-e89b-42d3-a456-426614174000'
const goodData = { match_id: matchId, player_id: matchId, roster_name: 'Los del jueves', result: 'win', goal_difference: 2 }
const now = new Date('2026-12-11T15:00:00Z')
const sub = (id: string, endpoint = `https://web.push.apple.com/${id}-xxxxxxxx`) => ({ id, endpoint, p256dh: 'p', auth: 'a' })

const notice = (over: Partial<ClaimedNotice> = {}): ClaimedNotice => ({
  outbox_id: 'n1', user_id: 'u1', kind: 'match_result', data: goodData, attempts: 1, created_at: '2026-12-11T14:00:00Z',
  enabled: true, quiet_start: null, quiet_end: null, time_zone: 'America/Argentina/Buenos_Aires', sent_last_hour: 0,
  subscriptions: [sub('s1')], ...over,
})

function harness(notices: ClaimedNotice[], statuses: Record<string, number | Error> = {}) {
  const completed: unknown[][] = []
  const recorded: unknown[][] = []
  const sent: string[] = []
  let active = 0
  let peak = 0
  const deps: DrainDeps = {
    claim: async () => notices,
    complete: async (...args) => { completed.push(args) },
    recordDelivery: async (...args) => { recorded.push(args) },
    send: async (subscription) => {
      sent.push(subscription.id)
      active++
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 1))
      active--
      const outcome = statuses[subscription.id] ?? 201
      if (outcome instanceof Error) throw outcome
      return outcome
    },
  }
  return { deps, completed, recorded, sent, peak: () => peak }
}

describe('drainOnce', () => {
  it('sends and completes', async () => {
    const h = harness([notice()])
    const counts = await drainOnce(h.deps, now)
    expect(counts).toEqual({ claimed: 1, sent: 1, skipped: 0, deferred: 0, retried: 0, failed: 0 })
    expect(h.completed).toEqual([['n1', 'sent', null, null]])
    expect(h.recorded).toEqual([['s1', 'ok']])
  })

  it('claims a bounded batch', async () => {
    let limit = 0
    const h = harness([])
    await drainOnce({ ...h.deps, claim: async (n) => { limit = n; return [] } }, now)
    expect(limit).toBe(BATCH_SIZE)
  })

  it('skips rate limited notices without sending', async () => {
    const h = harness([notice({ sent_last_hour: 4 })])
    const counts = await drainOnce(h.deps, now)
    expect(counts.skipped).toBe(1)
    expect(h.completed).toEqual([['n1', 'skipped', null, 'rate_limited']])
    expect(h.sent).toEqual([])
  })

  it('skips disabled accounts and accounts without devices', async () => {
    const h = harness([notice({ outbox_id: 'a', enabled: false }), notice({ outbox_id: 'b', subscriptions: [] })])
    await drainOnce(h.deps, now)
    expect(h.completed).toEqual([['a', 'skipped', null, 'disabled'], ['b', 'skipped', null, 'no_devices']])
  })

  it('defers during quiet hours until they end', async () => {
    // 15:00Z is 12:00 in Buenos Aires.
    const h = harness([notice({ quiet_start: 11, quiet_end: 14 })])
    const counts = await drainOnce(h.deps, now)
    expect(counts.deferred).toBe(1)
    expect(h.completed).toEqual([['n1', 'defer', new Date('2026-12-11T17:00:00Z'), 'quiet_hours']])
    expect(h.sent).toEqual([])
  })

  it('fails notices with too many attempts', async () => {
    const h = harness([notice({ attempts: 6 })])
    expect((await drainOnce(h.deps, now)).failed).toBe(1)
    expect(h.completed).toEqual([['n1', 'failed', null, 'too_many_attempts']])
  })

  it('fails invalid data without sending', async () => {
    const h = harness([notice({ data: { ...goodData, result: 'won' } }), notice({ outbox_id: 'n2', kind: 'mystery' })])
    const counts = await drainOnce(h.deps, now)
    expect(counts.failed).toBe(2)
    expect(h.completed).toEqual([['n1', 'failed', null, 'invalid_data'], ['n2', 'failed', null, 'invalid_data']])
    expect(h.sent).toEqual([])
  })

  it('cleans up gone devices and reports no_devices when all are gone', async () => {
    const h = harness([notice({ subscriptions: [sub('s1'), sub('s2')] })], { s1: 410, s2: 404 })
    const counts = await drainOnce(h.deps, now)
    expect(counts.skipped).toBe(1)
    expect(h.recorded).toEqual([['s1', 'gone'], ['s2', 'gone']])
    expect(h.completed).toEqual([['n1', 'skipped', null, 'no_devices']])
  })

  it('counts a notice as sent when any device accepted it', async () => {
    const h = harness([notice({ subscriptions: [sub('s1'), sub('s2'), sub('s3'), sub('s4')] })], { s1: 201, s2: 410, s3: 503, s4: 400 })
    const counts = await drainOnce(h.deps, now)
    expect(counts.sent).toBe(1)
    expect(h.completed).toEqual([['n1', 'sent', null, null]])
    expect(h.recorded).toEqual(expect.arrayContaining([['s1', 'ok'], ['s2', 'gone'], ['s4', 'error']]))
    expect(h.recorded).toHaveLength(3) // retry is not recorded
  })

  it('retries with backoff when only transient failures remain', async () => {
    const h = harness([notice({ attempts: 2, subscriptions: [sub('s1'), sub('s2')] })], { s1: 503, s2: 410 })
    const counts = await drainOnce(h.deps, now)
    expect(counts.retried).toBe(1)
    expect(h.completed).toEqual([['n1', 'retry', new Date(now.getTime() + 300_000), 'push_retry']])
  })

  it('treats a network throw as retry', async () => {
    const h = harness([notice()], { s1: new Error('connect timeout to https://secret') })
    await drainOnce(h.deps, now)
    expect(h.completed).toEqual([['n1', 'retry', new Date(now.getTime() + 60_000), 'push_retry']])
    expect(h.recorded).toEqual([])
  })

  it('fails when every device rejects the request', async () => {
    const h = harness([notice({ subscriptions: [sub('s1'), sub('s2')] })], { s1: 400, s2: 413 })
    expect((await drainOnce(h.deps, now)).failed).toBe(1)
    expect(h.completed).toEqual([['n1', 'failed', null, 'push_error']])
    expect(h.recorded).toEqual([['s1', 'error'], ['s2', 'error']])
  })

  it('never passes a disallowed endpoint to send', async () => {
    const h = harness([notice({ subscriptions: [sub('s1', 'https://169.254.169.254/latest/meta-data'), sub('s2')] })])
    const counts = await drainOnce(h.deps, now)
    expect(h.sent).toEqual(['s2'])
    expect(h.recorded).toEqual(expect.arrayContaining([['s1', 'error'], ['s2', 'ok']]))
    expect(counts.sent).toBe(1)
  })

  it('does not stop the batch when one notice blows up', async () => {
    const h = harness([notice({ outbox_id: 'bad' }), notice({ outbox_id: 'good', subscriptions: [sub('g1')] })])
    const original = h.deps.complete
    h.deps.complete = async (id, ...rest) => {
      if (id === 'bad') throw new Error('db down')
      return original(id, ...rest)
    }
    const counts = await drainOnce(h.deps, now)
    expect(counts).toMatchObject({ claimed: 2, sent: 1, failed: 1 })
    expect(h.completed).toEqual([['good', 'sent', null, null]])
  })

  it('bounds send concurrency', async () => {
    const many = Array.from({ length: 20 }, (_, i) => notice({ outbox_id: `n${i}`, subscriptions: [sub(`a${i}`), sub(`b${i}`)] }))
    const h = harness(many)
    const counts = await drainOnce(h.deps, now)
    expect(counts.sent).toBe(20)
    expect(h.peak()).toBeLessThanOrEqual(8)
    expect(h.peak()).toBeGreaterThan(1)
  })

  it('logs only counts and error classes', async () => {
    const lines: unknown[][] = []
    const h = harness([notice()], { s1: new Error('https://secret.example') })
    await drainOnce({ ...h.deps, log: (...args) => lines.push(args) }, now)
    expect(JSON.stringify(lines)).not.toContain('secret')
  })
})
