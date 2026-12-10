import type { PeriodPreset } from './types'

export const periodOptions: ReadonlyArray<{ value: PeriodPreset; label: string }> = [
  { value: 'today', label: 'Hoy' },
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
  { value: '90d', label: '90 días' },
  { value: 'all', label: 'Histórico' },
  { value: 'custom', label: 'Rango personalizado' },
]

export function adminHash(value: string) {
  return value === '#/admin'
}

export function validAdminRange(preset: PeriodPreset, from: string, to: string) {
  return preset !== 'custom' || Boolean(from && to && from < to)
}

const dateFormat = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeZone: 'UTC' })
const numberFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 })

export function formatDate(value: string) {
  return dateFormat.format(new Date(value))
}

export function metric(value: number | null | undefined, suffix = '') {
  return typeof value === 'number' && Number.isFinite(value) ? `${numberFormat.format(value)}${suffix}` : '—'
}
