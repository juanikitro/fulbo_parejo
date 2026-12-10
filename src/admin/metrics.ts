import { positionLabel } from '../data/catalog'
import { positions } from '../domain/types'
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

export function adminInterval(preset: PeriodPreset, from: string, to: string, current = new Date()) {
  if (preset === 'all') return {}
  if (preset === 'custom') return { from, to }
  const start = new Date(current)
  start.setUTCHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 1)
  const days = { today: 1, '7d': 7, '30d': 30, '90d': 90 }[preset]
  start.setUTCDate(start.getUTCDate() - days + 1)
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) }
}

const legacyPositionLabels = new Map([
  ['goalkeeper', 'Arquero'], ['defender', 'Defensor'], ['midfielder', 'Mediocampista'], ['forward', 'Delantero'],
])

export function adminPositionLabel(position: string | null | undefined) {
  const current = positions.find((code) => code === position)
  if (current !== undefined) return positionLabel[current]
  return legacyPositionLabels.get(position ?? '') ?? 'Sin posición'
}
