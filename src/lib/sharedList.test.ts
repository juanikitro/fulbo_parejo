import { expect, it } from 'vitest'
import { matchSharedNames, parseSharedList } from './sharedList'

it('parses a numbered WhatsApp list with emojis and markers', () => {
  const text = ['Fútbol del jueves:', '1. Juan ✅', '2) Pedro Gómez', '3 - Lucas voy', '• María', '5. Tomás ❌', '6. Nico (no)', '7. Seba no voy', '8. Ana (voy)'].join('\n')
  expect(parseSharedList(text)).toEqual(['Juan', 'Pedro Gómez', 'Lucas', 'María', 'Ana'])
})

it('splits on commas, trims and dedupes without regard to case or accents', () => {
  expect(parseSharedList('Juan, pedro , JUAN,  Jose, José,, ')).toEqual(['Juan', 'pedro', 'Jose'])
})

it('ignores urls and returns an empty list for text without names', () => {
  expect(parseSharedList('https://example.com/x')).toEqual([])
  expect(parseSharedList('')).toEqual([])
})

const roster = [
  { id: 'jp', name: 'Juan Pérez' }, { id: 'jm', name: 'Juan Martínez' }, { id: 'lu', name: 'Lucas' },
  { id: 'jo', name: 'José' }, { id: 'ma', name: 'María Paz' },
]

it('matches ignoring case and accents, exact first', () => {
  expect(matchSharedNames(['lucas', 'JOSE'], roster)).toEqual({ matchedIds: ['lu', 'jo'], unmatched: [] })
})

it('matches a unique prefix or first name and leaves ambiguous names unmatched', () => {
  expect(matchSharedNames(['Mari', 'Juan', 'Pedro'], roster)).toEqual({ matchedIds: ['ma'], unmatched: ['Juan', 'Pedro'] })
  expect(matchSharedNames(['Lucas Fernández'], roster).matchedIds).toEqual(['lu'])
})

it('prefers the exact name over a prefix and does not repeat players', () => {
  const players = [{ id: 'a', name: 'Juan' }, { id: 'b', name: 'Juanito' }]
  expect(matchSharedNames(['Juan', 'juan'], players)).toEqual({ matchedIds: ['a'], unmatched: [] })
})
