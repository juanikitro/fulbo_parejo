import { describe, expect, it } from 'vitest'
import { normalizePlayerName, parseWhatsAppList } from './whatsappList'

const names = (text: string) => parseWhatsAppList(text).entries.map(({ name }) => name)

describe('normalizePlayerName', () => {
  it('ignores case, accents, punctuation and repeated spaces', () => {
    expect(normalizePlayerName('  NICOLÁS   Pérez. ')).toBe('nicolas perez')
    expect(normalizePlayerName('Juan P.')).toBe('juan p')
    expect(normalizePlayerName('Muñoz')).toBe('munoz')
  })
})

describe('parseWhatsAppList', () => {
  it('reads every numbering style and bullet WhatsApp groups use', () => {
    expect(names('1. Juan\n2- Pedro\n3) Tomi\n4 - Lucho\n5: Fede\n6 Nico\n- Santi\n• Mati\n* Fran\n7️⃣ Pato\n🔟 Lean')).toEqual([
      'Juan', 'Pedro', 'Tomi', 'Lucho', 'Fede', 'Nico', 'Santi', 'Mati', 'Fran', 'Pato', 'Lean',
    ])
  })

  it('skips empty numbered slots and headers', () => {
    const parsed = parseWhatsAppList('*Lista jueves 21hs* ⚽\nCancha 3, Palermo\n\n1. Juan\n2. Pedro\n3.\n4. \n5)')
    expect(parsed.entries.map(({ name }) => name)).toEqual(['Juan', 'Pedro'])
    expect(parsed.skipped.map(({ reason }) => reason)).toEqual(['header', 'header', 'empty-slot', 'empty-slot', 'empty-slot'])
  })

  it('strips emojis, confirmations, mentions and WhatsApp formatting but keeps notes', () => {
    const parsed = parseWhatsAppList('1. Juan ✅\n2. *Pedro* (arquero)\n3. @Tomi 🔥🔥\n4. _Fede_ - llega 21:15\n5. Nico, de arquero\n6. 👟 Santi 👍🏽')
    expect(parsed.entries.map(({ name, note }) => [name, note])).toEqual([
      ['Juan', undefined], ['Pedro', 'arquero'], ['Tomi', undefined], ['Fede', 'llega 21:15'], ['Nico', 'de arquero'], ['Santi', undefined],
    ])
  })

  it('keeps the dot of a trailing initial', () => {
    expect(names('1. Juan P.\n2. Juan P. (arquero)\n3. Pedro.')).toEqual(['Juan P.', 'Juan P.', 'Pedro'])
  })

  it('keeps accents and compound names, and tidies all-lowercase or shouted names', () => {
    expect(names('1. josé maría\n2. NICOLÁS\n3. Juan Pablo\n4. De la Fuente')).toEqual(['José María', 'Nicolás', 'Juan Pablo', 'De la Fuente'])
  })

  it('adds a guest line for each +1', () => {
    const parsed = parseWhatsAppList('1. Juan +1\n2. Pedro + 2')
    expect(parsed.entries.map(({ name, plusOneOf }) => [name, plusOneOf])).toEqual([
      ['Juan', undefined], ['Invitado de Juan', 'Juan'],
      ['Pedro', undefined], ['Invitado de Pedro', 'Pedro'], ['Invitado 2 de Pedro', 'Pedro'],
    ])
  })

  it('puts names under Suplentes in the reserve section and Bajas or crossed-out names out', () => {
    const parsed = parseWhatsAppList('1. Juan\n2. Pedro ❌\n3. ~Tomi~\n\n*Suplentes:*\n1. Fede\n2. Nico\n\nBajas\n- Santi')
    expect(parsed.entries.map(({ name, section }) => [name, section])).toEqual([
      ['Juan', 'main'], ['Pedro', 'out'], ['Tomi', 'out'], ['Fede', 'reserve'], ['Nico', 'reserve'], ['Santi', 'out'],
    ])
    expect(parsed.skipped.filter(({ reason }) => reason === 'section')).toHaveLength(2)
  })

  it('accepts other reserve headings', () => {
    for (const heading of ['Reservas', '🔄 Lista de espera', 'BANCO:', 'Suplente']) {
      expect(parseWhatsAppList(`1. Juan\n${heading}\n1. Pedro`).entries[1]!.section).toBe('reserve')
    }
  })

  it('marks repeated names as duplicates of the first one, ignoring case and accents', () => {
    const parsed = parseWhatsAppList('1. Nicolás\n2. Pedro\n3. nicolas\n4. NICOLAS ✅')
    expect(parsed.entries.map(({ key, duplicateOf }) => [key, duplicateOf])).toEqual([
      ['l1', undefined], ['l2', undefined], ['l3', 'l1'], ['l4', 'l1'],
    ])
  })

  it('reads a plain list without numbers as one name per line, dropping obvious headers', () => {
    expect(names('Partido jueves 21hs:\nJuan\nPedro\n\nTomi')).toEqual(['Juan', 'Pedro', 'Tomi'])
  })

  it('ignores unreadable lines (no letters or too long) instead of inventing players', () => {
    const parsed = parseWhatsAppList(`1. 👍👍\n2. @5491122334455\n3. ${'a'.repeat(61)}\n4. Juan`)
    expect(parsed.entries.map(({ name }) => name)).toEqual(['Juan'])
    expect(parsed.skipped.map(({ reason }) => reason)).toEqual(['empty-slot', 'unreadable', 'unreadable'])
  })

  it('handles Windows line breaks and an empty paste', () => {
    expect(names('1. Juan\r\n2. Pedro\r\n')).toEqual(['Juan', 'Pedro'])
    expect(parseWhatsAppList('   \n\n')).toEqual({ entries: [], skipped: [] })
  })

  it('gives every entry its source line and a stable key', () => {
    const [first, second] = parseWhatsAppList('Lista\n1. Juan\n\n2. Pedro').entries
    expect([first!.line, first!.key, second!.line, second!.key]).toEqual([2, 'l2', 4, 'l4'])
  })
})
