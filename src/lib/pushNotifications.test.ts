import { describe, expect, it, vi } from 'vitest'
import { pushControlView, disablePush, enablePush, isPushEnabled, pushSupport, syncPushSubscription, urlBase64ToUint8Array, type PushEnv } from './pushNotifications'

const KEY = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'

function setup(overrides: { permission?: NotificationPermission; request?: NotificationPermission; key?: string; existing?: boolean; existingKey?: Uint8Array | null; rpcError?: boolean; noSw?: boolean; noPush?: boolean; noNotification?: boolean; owner?: string | null; neverReady?: boolean } = {}) {
  const calls: string[] = []
  const subJson = { endpoint: 'https://push.example/abc', keys: { p256dh: 'P256', auth: 'AUTH' } }
  const makeSub = (appKey: Uint8Array | null) => ({
    endpoint: subJson.endpoint,
    options: { applicationServerKey: appKey ? (appKey.slice().buffer as ArrayBuffer) : null },
    toJSON: () => subJson,
    unsubscribe: vi.fn(async () => { calls.push('unsubscribe'); return true }),
  })
  let current: ReturnType<typeof makeSub> | null = overrides.existing ? makeSub(overrides.existingKey === undefined ? urlBase64ToUint8Array(KEY) : overrides.existingKey) : null
  const subscribe = vi.fn(async (opts: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => { calls.push('subscribe'); current = makeSub(opts.applicationServerKey); return current })
  const registration = { pushManager: { getSubscription: async () => current, subscribe } }
  const permission = { value: overrides.permission ?? 'default' }
  const requestPermission = vi.fn(async () => { calls.push('request'); permission.value = overrides.request ?? 'granted'; return permission.value })
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => { calls.push(`rpc:${fn}`); return { error: overrides.rpcError ? new Error('rpc') : null } })
  const ownerBox = { value: overrides.owner === undefined ? 'user-a' : overrides.owner }
  const env: PushEnv = {
    vapidPublicKey: overrides.key ?? KEY,
    serviceWorker: overrides.noSw ? undefined : { ready: overrides.neverReady ? new Promise<typeof registration>(() => undefined) : Promise.resolve(registration) },
    hasPushManager: !overrides.noPush,
    notification: overrides.noNotification ? undefined : { get permission() { return permission.value }, requestPermission },
    rpc,
    owner: { get: () => ownerBox.value, set: (id) => { ownerBox.value = id } },
    readyTimeoutMs: 20,
  }
  return { env, ownerBox, calls, rpc, subscribe, requestPermission, getSub: () => current }
}

describe('pushSupport', () => {
  it('reports each state', () => {
    expect(pushSupport(setup({ noSw: true }).env)).toBe('unsupported')
    expect(pushSupport(setup({ noPush: true }).env)).toBe('unsupported')
    expect(pushSupport(setup({ noNotification: true }).env)).toBe('unsupported')
    expect(pushSupport(setup({ key: '' }).env)).toBe('unconfigured')
    expect(pushSupport(setup({ key: '  ' }).env)).toBe('unconfigured')
    expect(pushSupport(setup({ permission: 'denied' }).env)).toBe('denied')
    expect(pushSupport(setup().env)).toBe('default')
    expect(pushSupport(setup({ permission: 'granted' }).env)).toBe('granted')
  })
  it('prefers unsupported over unconfigured', () => {
    expect(pushSupport(setup({ noSw: true, key: '' }).env)).toBe('unsupported')
  })
})

it('decodes a base64url VAPID key', () => {
  const bytes = urlBase64ToUint8Array(KEY)
  expect(bytes).toHaveLength(65)
  expect(bytes[0]).toBe(4)
  expect([...urlBase64ToUint8Array('-_8')]).toEqual([251, 255])
})

describe('isPushEnabled', () => {
  it('needs a subscription and granted permission', async () => {
    expect(await isPushEnabled(setup({ permission: 'granted', existing: true }).env)).toBe(true)
    expect(await isPushEnabled(setup({ permission: 'granted' }).env)).toBe(false)
    expect(await isPushEnabled(setup({ permission: 'default', existing: true }).env)).toBe(false)
    expect(await isPushEnabled(setup({ noSw: true }).env)).toBe(false)
  })
})

describe('enablePush', () => {
  it('requests permission, subscribes and registers the keys', async () => {
    const t = setup()
    expect(await enablePush(t.env, 'user-a')).toEqual({ status: 'enabled' })
    expect(t.calls).toEqual(['request', 'subscribe', 'rpc:register_push_subscription'])
    expect(t.subscribe.mock.calls[0][0].userVisibleOnly).toBe(true)
    expect(t.rpc).toHaveBeenCalledWith('register_push_subscription', { p_endpoint: 'https://push.example/abc', p_p256dh: 'P256', p_auth: 'AUTH' })
  })
  it('returns a typed result and does not subscribe when permission is not granted', async () => {
    const t = setup({ request: 'denied' })
    expect(await enablePush(t.env, 'user-a')).toEqual({ status: 'denied' })
    expect(t.subscribe).not.toHaveBeenCalled()
    expect((await enablePush(setup({ request: 'default' }).env, 'user-a'))).toEqual({ status: 'dismissed' })
  })
  it('refuses when unsupported or unconfigured without prompting', async () => {
    const t = setup({ key: '' })
    expect(await enablePush(t.env, 'user-a')).toEqual({ status: 'unconfigured' })
    expect(t.requestPermission).not.toHaveBeenCalled()
    expect(await enablePush(setup({ noPush: true }).env, 'user-a')).toEqual({ status: 'unsupported' })
  })
  it('rolls back the browser subscription when the server registration fails', async () => {
    const t = setup({ rpcError: true })
    const result = await enablePush(t.env, 'user-a')
    expect(result.status).toBe('error')
    expect(t.calls).toEqual(['request', 'subscribe', 'rpc:register_push_subscription', 'unsubscribe'])
  })
  it('reports a subscribe failure as an error', async () => {
    const t = setup()
    t.subscribe.mockRejectedValueOnce(new Error('boom'))
    expect((await enablePush(t.env, 'user-a')).status).toBe('error')
  })
})

describe('disablePush', () => {
  it('unregisters on the server and then unsubscribes', async () => {
    const t = setup({ permission: 'granted', existing: true })
    expect(await disablePush(t.env)).toEqual({ status: 'disabled' })
    expect(t.calls).toEqual(['rpc:unregister_push_subscription', 'unsubscribe'])
    expect(t.rpc).toHaveBeenCalledWith('unregister_push_subscription', { p_endpoint: 'https://push.example/abc' })
  })
  it('still unsubscribes locally when the network call fails', async () => {
    const t = setup({ permission: 'granted', existing: true })
    t.rpc.mockRejectedValueOnce(new TypeError('offline'))
    expect(await disablePush(t.env)).toEqual({ status: 'disabled' })
    expect(t.calls).toContain('unsubscribe')
  })
  it('is a no-op without a subscription', async () => {
    const t = setup({ permission: 'granted' })
    expect(await disablePush(t.env)).toEqual({ status: 'disabled' })
    expect(t.rpc).not.toHaveBeenCalled()
  })
})

describe('syncPushSubscription', () => {
  it('never prompts or subscribes when permission is not granted', async () => {
    for (const permission of ['default', 'denied'] as const) {
      const t = setup({ permission, existing: true })
      await syncPushSubscription(t.env, 'user-a')
      expect(t.calls).toEqual([])
    }
  })
  it('does nothing when granted but there is no subscription', async () => {
    const t = setup({ permission: 'granted' })
    await syncPushSubscription(t.env, 'user-a')
    expect(t.calls).toEqual([])
  })
  it('re-registers the existing subscription', async () => {
    const t = setup({ permission: 'granted', existing: true })
    await syncPushSubscription(t.env, 'user-a')
    expect(t.calls).toEqual(['rpc:register_push_subscription'])
    expect(t.requestPermission).not.toHaveBeenCalled()
  })
  it('silently resubscribes when the VAPID key rotated', async () => {
    const t = setup({ permission: 'granted', existing: true, existingKey: new Uint8Array([4, 1, 2, 3]) })
    await syncPushSubscription(t.env, 'user-a')
    expect(t.calls).toEqual(['unsubscribe', 'subscribe', 'rpc:register_push_subscription'])
    expect(t.requestPermission).not.toHaveBeenCalled()
  })
  it('does nothing when unconfigured and never throws', async () => {
    const t = setup({ permission: 'granted', existing: true, key: '' })
    await syncPushSubscription(t.env, 'user-a')
    expect(t.calls).toEqual([])
    const failing = setup({ permission: 'granted', existing: true, rpcError: true })
    await expect(syncPushSubscription(failing.env, 'user-a')).resolves.toBeUndefined()
  })
})

describe('pushControlView', () => {
  it('maps support states to the control', () => {
    expect(pushControlView('unconfigured', false, false)).toEqual({ kind: 'hidden' })
    expect(pushControlView('unsupported', false, false)).toMatchObject({ kind: 'note', text: expect.stringContaining('iPhone') })
    expect(pushControlView('denied', false, false)).toMatchObject({ kind: 'note', text: expect.stringContaining('Bloqueaste') })
    expect(pushControlView('default', true, false)).toEqual({ kind: 'toggle', checked: false, disabled: false })
    expect(pushControlView('granted', true, true)).toEqual({ kind: 'toggle', checked: true, disabled: true })
  })
})

describe('per-account opt-in on a shared device', () => {
  it('remembers which account enabled push and forgets it on disable', async () => {
    const t = setup({ owner: null })
    expect(await enablePush(t.env, 'user-a')).toEqual({ status: 'enabled' })
    expect(t.ownerBox.value).toBe('user-a')
    expect(await disablePush(t.env)).toEqual({ status: 'disabled' })
    expect(t.ownerBox.value).toBeNull()
  })
  it('re-registers only for the account that opted in', async () => {
    const t = setup({ permission: 'granted', existing: true, owner: 'user-a' })
    await syncPushSubscription(t.env, 'user-a')
    expect(t.calls).toEqual(['rpc:register_push_subscription'])
  })
  it('drops a subscription left by another account instead of moving it to the new one', async () => {
    const t = setup({ permission: 'granted', existing: true, owner: 'user-a' })
    await syncPushSubscription(t.env, 'user-b')
    expect(t.calls).toEqual(['unsubscribe'])
    expect(t.ownerBox.value).toBeNull()
  })
  it('drops a subscription with no recorded owner', async () => {
    const t = setup({ permission: 'granted', existing: true, owner: null })
    await syncPushSubscription(t.env, 'user-b')
    expect(t.calls).toEqual(['unsubscribe'])
  })
})

describe('a service worker that never becomes ready', () => {
  it('ends enablePush with an error instead of hanging', async () => {
    const t = setup({ neverReady: true })
    expect((await enablePush(t.env, 'user-a')).status).toBe('error')
  })
  it('ends isPushEnabled and disablePush', async () => {
    expect(await isPushEnabled(setup({ permission: 'granted', neverReady: true }).env)).toBe(false)
    expect((await disablePush(setup({ neverReady: true }).env)).status).toBe('error')
  })
})
