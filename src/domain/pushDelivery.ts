// Drain orchestration for the push sender. Everything effectful (database, HTTP) is injected.
import { renderNotification, type NotificationPayload } from './pushMessages'
import {
  classifyPushResponse, decideDelivery, isAllowedPushEndpoint, retryDelayMs, type PushNotice, type PushSubscriptionRow,
} from './pushPolicy'

export const BATCH_SIZE = 50
export const SEND_CONCURRENCY = 8

export type ClaimedNotice = PushNotice & {
  outbox_id: string
  user_id: string
  kind: string
  data: unknown
  created_at: string
}
export type CompleteStatus = 'sent' | 'skipped' | 'failed' | 'retry' | 'defer'
export type SendOptions = { topic: string }
export type DrainDeps = {
  claim: (limit: number) => Promise<ClaimedNotice[]>
  complete: (outboxId: string, status: CompleteStatus, notBefore: Date | null, error: string | null) => Promise<void>
  recordDelivery: (subscriptionId: string, result: 'ok' | 'gone' | 'error') => Promise<void>
  /** Resolves with the HTTP status of the push service; may throw on network errors. */
  send: (subscription: PushSubscriptionRow, payload: NotificationPayload, options: SendOptions) => Promise<number>
  /** Receives only counts and error classes, never endpoints, keys, payloads or user ids. */
  log?: (message: string, fields?: Record<string, string | number>) => void
}
export type DrainCounts = { claimed: number; sent: number; skipped: number; deferred: number; retried: number; failed: number }

function limiter(max: number) {
  let active = 0
  const waiting: (() => void)[] = []
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve))
    active++
    try {
      return await task()
    } finally {
      active--
      waiting.shift()?.()
    }
  }
}

export async function drainOnce(deps: DrainDeps, now: Date): Promise<DrainCounts> {
  const notices = await deps.claim(BATCH_SIZE)
  const counts: DrainCounts = { claimed: notices.length, sent: 0, skipped: 0, deferred: 0, retried: 0, failed: 0 }
  const limited = limiter(SEND_CONCURRENCY)

  async function deliver(notice: ClaimedNotice, payload: NotificationPayload) {
    const results = await Promise.all(notice.subscriptions.map(async (subscription) => {
      if (!isAllowedPushEndpoint(subscription.endpoint)) {
        await deps.recordDelivery(subscription.id, 'error')
        return 'error' as const
      }
      let result: ReturnType<typeof classifyPushResponse>
      try {
        result = classifyPushResponse(await limited(() => deps.send(subscription, payload, { topic: payload.topic })))
      } catch {
        result = 'retry'
      }
      if (result !== 'retry') await deps.recordDelivery(subscription.id, result)
      return result
    }))
    if (results.includes('ok')) {
      await deps.complete(notice.outbox_id, 'sent', null, null)
      counts.sent++
    } else if (results.includes('retry')) {
      await deps.complete(notice.outbox_id, 'retry', new Date(now.getTime() + retryDelayMs(notice.attempts)), 'push_retry')
      counts.retried++
    } else if (results.every((result) => result === 'gone')) {
      await deps.complete(notice.outbox_id, 'skipped', null, 'no_devices')
      counts.skipped++
    } else {
      await deps.complete(notice.outbox_id, 'failed', null, 'push_error')
      counts.failed++
    }
  }

  async function handle(notice: ClaimedNotice) {
    const decision = decideDelivery(notice, now)
    if (decision.action === 'skip') {
      await deps.complete(notice.outbox_id, 'skipped', null, decision.reason)
      counts.skipped++
    } else if (decision.action === 'fail') {
      await deps.complete(notice.outbox_id, 'failed', null, decision.reason)
      counts.failed++
    } else if (decision.action === 'defer') {
      await deps.complete(notice.outbox_id, 'defer', decision.until, decision.reason)
      counts.deferred++
    } else {
      let payload: NotificationPayload
      try {
        payload = renderNotification(notice.kind, notice.data)
      } catch {
        await deps.complete(notice.outbox_id, 'failed', null, 'invalid_data')
        counts.failed++
        return
      }
      await deliver(notice, payload)
    }
  }

  await Promise.all(notices.map(async (notice) => {
    try {
      await handle(notice)
    } catch (error) {
      // The lease expires and the notice is retried; keep going with the rest of the batch.
      counts.failed++
      deps.log?.('notice_error', { errorClass: error instanceof Error ? error.name : 'unknown' })
    }
  }))
  deps.log?.('drain', { ...counts })
  return counts
}
