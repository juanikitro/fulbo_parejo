import { describe, expect, it } from 'vitest'
import { formatMatchShareText, formatMatchShareTitle, formatShareMovement } from './matchShare'

describe('formatMatchShareText with hype', () => {
  it('puts the hype line right before the link', () => {
    const text = formatMatchShareText({ name: 'Claro', players: [] }, { name: 'Oscuro', players: [] }, undefined, { link: 'https://x/partido/t', hype: 'Claro llega con chapa de favorito.' })
    expect(text.endsWith('🔥 Claro llega con chapa de favorito.\n\nMirá el partido: https://x/partido/t')).toBe(true)
    expect(formatMatchShareText({ name: 'Claro', players: [] }, { name: 'Oscuro', players: [] })).not.toContain('🔥')
  })
})

describe('formatMatchShareText', () => {
  it('includes both team rosters in the fallback text', () => {
    const summary = formatMatchShareText(
      { name: 'Equipo Claro', players: [{ name: 'Samu' }, { name: 'Moni' }] },
      { name: 'Equipo Oscuro', players: [{ name: 'Bates' }, { name: 'Feli' }] },
    )

    expect(summary).toBe('Equipo Claro\n• Samu\n• Moni\n\nVS\n\nEquipo Oscuro\n• Bates\n• Feli')
  })
})

it('marks guests and includes an unassigned guest in the shared lineup', () => {
  expect(formatMatchShareText(
    { name: 'Claro', players: [{ name: 'Sol', kind: 'guest' }] },
    { name: 'Oscuro', players: [{ name: 'Luz' }] },
    { name: 'Teo', kind: 'guest' },
  )).toBe('Claro\n• Sol (invitado)\n\nVS\n\nOscuro\n• Luz\n\nSin asignar: Teo (invitado)')
})

it('restores the roster title and signed movement without showing zero or missing movements', () => {
  expect(formatMatchShareTitle('  Los Pibes  ')).toBe('Los Pibes')
  expect(formatMatchShareTitle('  ')).toBe('Partido armado')
  expect(formatShareMovement(1.25)).toEqual({ text: '↑ +1.25', color: '#9fdf76' })
  expect(formatShareMovement(-0.5)).toEqual({ text: '↓ -0.50', color: '#ff9c8e' })
  expect(formatShareMovement(0)).toBeNull()
  expect(formatShareMovement(undefined)).toBeNull()
})

it('leads with the venue and time header and ends with the public link when present', () => {
  expect(formatMatchShareText(
    { name: 'Claro', players: [{ name: 'Sol' }] },
    { name: 'Oscuro', players: [{ name: 'Luz' }] },
    undefined,
    { header: 'El Globito · 21hs · Jueves 17/12', link: 'https://fulbo.example/partido/abc' },
  )).toBe('El Globito · 21hs · Jueves 17/12\n\nClaro\n• Sol\n\nVS\n\nOscuro\n• Luz\n\nMirá el partido: https://fulbo.example/partido/abc')
  expect(formatMatchShareText({ name: 'A', players: [] }, { name: 'B', players: [] }, undefined, { header: '' }))
    .toBe('A\n\n\nVS\n\nB\n')
})
