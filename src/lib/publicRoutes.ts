export type PublicRoute = 'privacy' | 'delete-account'

const routes: Record<string, PublicRoute> = {
  '/privacidad': 'privacy',
  '/borrar-cuenta': 'delete-account',
}

// Public pages are rendered without login or Supabase configuration.
export function resolvePublicRoute(pathname: string): PublicRoute | null {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return Object.hasOwn(routes, normalized) ? routes[normalized] : null
}
