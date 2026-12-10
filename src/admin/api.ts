import type { AdminAccess, AdminFilter, AdminSummary } from './types'
import { supabase } from '../lib/supabase'

export class AdminRequestError extends Error {
  constructor(public readonly kind: 'denied' | 'unavailable') {
    super(kind === 'denied' ? 'No tenés permiso para acceder a esta sección.' : 'No se pudo cargar el tablero.')
  }
}

export function adminRequest(action: 'access'): Promise<AdminAccess>
export function adminRequest(action: 'summary', filters?: AdminFilter): Promise<AdminSummary>
export async function adminRequest(action: 'access' | 'summary', filters?: AdminFilter) {
  if (!supabase) throw new AdminRequestError('unavailable')
  const { data, error, response } = await supabase.functions.invoke<AdminAccess | AdminSummary>('admin-metrics', {
    body: action === 'summary' && filters
      ? { action, preset: filters.preset, from: filters.from, to: filters.to }
      : { action },
  })
  const status = response?.status ?? (error as { context?: Response } | null)?.context?.status
  if (status === 401 || status === 403) throw new AdminRequestError('denied')
  if (error || !data) throw new AdminRequestError('unavailable')
  return data
}

export async function isAdmin() {
  try {
    const access = await adminRequest('access')
    return access.isAdmin === true && access.role === 'superadmin'
  } catch {
    return false
  }
}
