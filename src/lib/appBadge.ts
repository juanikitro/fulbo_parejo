/** Home-screen badge for a match that was built but has no saved result yet (Badging API, feature-detected). */
type BadgeNavigator = { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }

export async function syncAppBadge(pending: boolean, nav: BadgeNavigator | undefined = typeof navigator === 'undefined' ? undefined : navigator): Promise<void> {
  try {
    if (pending) await nav?.setAppBadge?.(1)
    else await nav?.clearAppBadge?.()
  } catch { /* The badge is a nicety: ignore unsupported or denied calls. */ }
}
