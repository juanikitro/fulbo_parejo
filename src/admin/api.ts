import type { AdminAccess, AdminDetailOptions, AdminDetailPage, AdminDirectoryOptions, AdminDirectoryPage, AdminFilter, AdminSummary } from './types'
import { supabase } from '../lib/supabase'

export class AdminRequestError extends Error {
  constructor(public readonly kind: 'denied' | 'unavailable' | 'not_found' | 'invalid_request') {
    super(kind === 'denied' ? 'No tenés permiso para acceder a esta sección.' : 'No se pudo cargar el tablero.')
  }
}

export function adminRequest(action: 'access'): Promise<AdminAccess>
export function adminRequest(action: 'summary', filters?: AdminFilter): Promise<AdminSummary>
export function adminRequest(action: 'directory', options: AdminDirectoryOptions): Promise<AdminDirectoryPage>
export function adminRequest(action: 'directory-detail', options: AdminDetailOptions): Promise<AdminDetailPage>
export async function adminRequest(action: 'access' | 'summary' | 'directory' | 'directory-detail', options?: AdminFilter | AdminDirectoryOptions | AdminDetailOptions) {
  if (!supabase) throw new AdminRequestError('unavailable')
  const body: Record<string, unknown> = { action }
  if (action === 'summary' && options && 'preset' in options) {
    const { preset, from, to } = options
    Object.assign(body, { preset, from, to })
  }
  if (options && 'resource' in options) {
    const { resource, page } = options
    if (action === 'directory' && !('id' in options)) {
      const { status, from, to, ratingScale, teamSize } = options
      Object.assign(body, { resource, page, status, from, to, ratingScale, teamSize })
    } else if (action === 'directory-detail' && 'id' in options) {
      Object.assign(body, { resource, page, id: options.id })
    }
  }
  const { data, error, response } = await supabase.functions.invoke<AdminAccess | AdminSummary | AdminDirectoryPage | AdminDetailPage>(
    'admin-metrics', { body },
  )
  const status = response?.status ?? (error as { context?: Response } | null)?.context?.status
  if (status === 401 || status === 403) throw new AdminRequestError('denied')
  if (status === 404) throw new AdminRequestError('not_found')
  if (status === 400) throw new AdminRequestError('invalid_request')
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
