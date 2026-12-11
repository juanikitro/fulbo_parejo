export type HapticKind = 'tick' | 'success' | 'warning'

/** Vibration patterns in ms: a single short pulse, a rising double pulse and a firm double pulse. */
export const hapticPatterns: Record<HapticKind, number | number[]> = {
  tick: 10,
  success: [12, 40, 18],
  warning: [30, 40, 30],
}

type HapticEnv = { vibrate?: (pattern: number | number[]) => boolean; reducedMotion: () => boolean }

function browserEnv(): HapticEnv {
  const vibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' ? navigator.vibrate.bind(navigator) : undefined
  return { vibrate, reducedMotion: () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches }
}

/** Short vibration feedback. Silent when the device cannot vibrate or the user asks for reduced motion. */
export function haptic(kind: HapticKind, env: HapticEnv = browserEnv()) {
  if (!env.vibrate || env.reducedMotion()) return
  try { env.vibrate(hapticPatterns[kind]) } catch { /* vibration is only a nicety */ }
}
