import { supabase } from './supabase'

// Web Push opt-in. Every browser API is injected through PushEnv so the logic runs in node tests;
// browserPushEnv() binds the real ones. The VAPID public key is a build-time public value.

export type PushSupport = 'unsupported' | 'unconfigured' | 'denied' | 'default' | 'granted'
export type EnablePushResult =
  | { status: 'enabled' }
  | { status: 'unsupported' | 'unconfigured' | 'denied' | 'dismissed' }
  | { status: 'error'; message: string }
export type DisablePushResult = { status: 'disabled' } | { status: 'error'; message: string }

type SubscriptionLike = {
  endpoint: string
  options?: { applicationServerKey?: ArrayBuffer | null }
  toJSON(): { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
  unsubscribe(): Promise<boolean>
}
type RegistrationLike = {
  pushManager: {
    getSubscription(): Promise<SubscriptionLike | null>
    subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }): Promise<SubscriptionLike>
  }
}

export type PushEnv = {
  vapidPublicKey: string
  serviceWorker?: { ready: Promise<RegistrationLike> }
  hasPushManager: boolean
  notification?: { readonly permission: NotificationPermission | string; requestPermission(): Promise<NotificationPermission | string> }
  rpc: (fn: 'register_push_subscription' | 'unregister_push_subscription', args: Record<string, string>) => Promise<{ error: unknown }>
  /** The account that opted in on this device; push follows that account only. */
  owner?: { get(): string | null; set(userId: string | null): void }
  /** How long to wait for the service worker before giving up (default 5 s). */
  readyTimeoutMs?: number
}

const OWNER_KEY = 'fulbo-parejo-push-owner'

export function browserPushEnv(): PushEnv {
  const hasWindow = typeof window !== 'undefined'
  return {
    vapidPublicKey: (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '',
    serviceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker as unknown as PushEnv['serviceWorker'] : undefined,
    hasPushManager: hasWindow && 'PushManager' in window,
    notification: hasWindow && 'Notification' in window ? Notification : undefined,
    rpc: async (fn, args) => {
      if (!supabase) return { error: new Error('Falta configurar Supabase.') }
      return supabase.rpc(fn, args)
    },
    owner: {
      get: () => { try { return localStorage.getItem(OWNER_KEY) } catch { return null } },
      set: (userId) => { try { if (userId) localStorage.setItem(OWNER_KEY, userId); else localStorage.removeItem(OWNER_KEY) } catch { /* storage unavailable */ } },
    },
  }
}

export function pushSupport(env: PushEnv): PushSupport {
  if (!env.serviceWorker || !env.hasPushManager || !env.notification) return 'unsupported'
  if (!env.vapidPublicKey.trim()) return 'unconfigured'
  const permission = env.notification.permission
  return permission === 'granted' || permission === 'denied' ? permission : 'default'
}

export function urlBase64ToUint8Array(key: string) {
  const base64 = key.trim().replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(key.trim().length / 4) * 4, '=')
  const raw = atob(base64)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

const errorText = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback

async function currentSubscription(env: PushEnv) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('El servicio de avisos no está listo. Volvé a intentarlo.')), env.readyTimeoutMs ?? 5000) })
  const registration = await Promise.race([env.serviceWorker!.ready, timeout]).finally(() => clearTimeout(timer))
  return { registration, subscription: await registration.pushManager.getSubscription() }
}

async function registerOnServer(env: PushEnv, subscription: SubscriptionLike) {
  const json = subscription.toJSON()
  const response = await env.rpc('register_push_subscription', {
    p_endpoint: json.endpoint ?? subscription.endpoint,
    p_p256dh: json.keys?.p256dh ?? '',
    p_auth: json.keys?.auth ?? '',
  })
  if (response.error) throw response.error
}

export async function isPushEnabled(env: PushEnv) {
  if (pushSupport(env) !== 'granted') return false
  try { return (await currentSubscription(env)).subscription !== null } catch { return false }
}

/**
 * Asks for permission and subscribes this device. It MUST only be called from a user gesture
 * (a click or change handler), never on load: browsers ignore or penalise unprompted requests.
 */
export async function enablePush(env: PushEnv, userId: string): Promise<EnablePushResult> {
  const support = pushSupport(env)
  if (support === 'unsupported' || support === 'unconfigured') return { status: support }
  if (support === 'denied') return { status: 'denied' }
  try {
    const permission = await env.notification!.requestPermission()
    if (permission === 'denied') return { status: 'denied' }
    if (permission !== 'granted') return { status: 'dismissed' }
    const { registration, subscription: existing } = await currentSubscription(env)
    const subscription = existing ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(env.vapidPublicKey) })
    try {
      await registerOnServer(env, subscription)
    } catch (error) {
      await subscription.unsubscribe().catch(() => false)
      return { status: 'error', message: errorText(error, 'No se pudieron activar los avisos.') }
    }
    env.owner?.set(userId)
    return { status: 'enabled' }
  } catch (error) {
    return { status: 'error', message: errorText(error, 'No se pudieron activar los avisos.') }
  }
}

export async function disablePush(env: PushEnv): Promise<DisablePushResult> {
  if (!env.serviceWorker) return { status: 'disabled' }
  try {
    const { subscription } = await currentSubscription(env)
    env.owner?.set(null)
    if (!subscription) return { status: 'disabled' }
    // A network failure must not keep the device subscribed: the sender drops dead endpoints on 404/410.
    await Promise.resolve(env.rpc('unregister_push_subscription', { p_endpoint: subscription.endpoint })).catch(() => undefined)
    await subscription.unsubscribe()
    return { status: 'disabled' }
  } catch (error) {
    return { status: 'error', message: errorText(error, 'No se pudieron desactivar los avisos.') }
  }
}

const sameKey = (buffer: ArrayBuffer, key: Uint8Array) => {
  const bytes = new Uint8Array(buffer)
  return bytes.length === key.length && bytes.every((byte, index) => byte === key[index])
}

/**
 * For app start after sign-in. Never prompts: it only acts when permission is already granted and
 * this account is the one that opted in on this device.
 * Re-registers the subscription (the sender may have deleted the server copy after a 404/410) and
 * silently resubscribes when the configured VAPID key changed. Never throws.
 */
export async function syncPushSubscription(env: PushEnv, userId: string): Promise<void> {
  if (pushSupport(env) !== 'granted') return
  try {
    const { registration, subscription } = await currentSubscription(env)
    if (!subscription) return
    if (env.owner && env.owner.get() !== userId) {
      // Left by another account (its sign-out cleanup did not finish): never move it to this account,
      // which did not opt in. Unsubscribing kills the endpoint; the sender then deletes it on 404/410.
      await subscription.unsubscribe()
      env.owner.set(null)
      return
    }
    let active = subscription
    const applied = subscription.options?.applicationServerKey
    const wanted = urlBase64ToUint8Array(env.vapidPublicKey)
    if (applied && !sameKey(applied, wanted)) {
      await subscription.unsubscribe()
      active = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted })
    }
    await registerOnServer(env, active)
  } catch { /* Best effort: the next app start retries. */ }
}

export const PUSH_HELP = 'Te avisamos cuando se carga el resultado de un partido en el que jugaste.'
export const PUSH_UNSUPPORTED = 'Este navegador no admite notificaciones. En iPhone, instalá la app en la pantalla de inicio para recibirlas.'
export const PUSH_DENIED = 'Bloqueaste las notificaciones. Activalas desde los ajustes del navegador.'

export type PushControlView =
  | { kind: 'hidden' }
  | { kind: 'note'; text: string }
  | { kind: 'toggle'; checked: boolean; disabled: boolean }

export function pushControlView(support: PushSupport, enabled: boolean, busy: boolean): PushControlView {
  if (support === 'unconfigured') return { kind: 'hidden' }
  if (support === 'unsupported') return { kind: 'note', text: PUSH_UNSUPPORTED }
  if (support === 'denied') return { kind: 'note', text: PUSH_DENIED }
  return { kind: 'toggle', checked: enabled && support === 'granted', disabled: busy }
}
