/**
 * Parses the call-up list a WhatsApp group passes around ("1. Juan\n2. Pedro…") into names.
 * Pure: no roster knowledge here; matching against players lives in `callupListReview.ts`.
 */

/** `main`: plays. `reserve`: listed under "Suplentes" and similar. `out`: dropped (❌, ~tachado~, "Bajas"). */
export type ListSection = 'main' | 'reserve' | 'out'

export type ListEntry = {
  /** Stable per paste: `l<line>`, plus `+<n>` for the guests a `+1` brings. */
  key: string
  /** 1-based line in the pasted text. */
  line: number
  raw: string
  name: string
  normalized: string
  section: ListSection
  note?: string
  /** Name of the person whose `+1` produced this entry. */
  plusOneOf?: string
  /** Key of the first entry with the same normalized name. */
  duplicateOf?: string
}

export type SkipReason = 'header' | 'section' | 'empty-slot' | 'unreadable'
export type ParsedList = { entries: ListEntry[]; skipped: { line: number; raw: string; reason: SkipReason }[] }

export const listNameMaxLength = 60
const maxPlusOnes = 5

export function normalizePlayerName(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

const emoji = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}️‍⃣]/gu
const keycapNumber = /^(?:[0-9]️?⃣)+|^\u{1F51F}/u
const numbered = /^\d{1,3}(?:\s*[.):\-–—°º]+|\s+(?=\S))/u
const bullet = /^[-–—•·*▪▫◦►▶→‣⁃]\s+/u
const reserveHeading = /^(?:suplentes?|reservas?|banco|lista de espera|en espera)\b/
const outHeading = /^(?:bajas?|no (?:van|vienen|juegan|puede|pueden)|out)\b/
const headerWords = /\b(?:lista|partido|fulbo|futbol|cancha|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|hs|hora|horario|equipos?)\b/

const tidyCase = (name: string) => {
  const letters = name.replace(/[^\p{L}]/gu, '')
  if (letters !== letters.toLowerCase() && letters !== letters.toUpperCase()) return name
  const lowerWords = new Set(['de', 'del', 'la', 'las', 'los', 'y'])
  return name.toLowerCase().split(' ').map((word, index) => index > 0 && lowerWords.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

type Marker = 'numbered' | 'bullet' | null

function stripMarker(line: string): { marker: Marker; rest: string } {
  let rest = line.trim()
  const bulletMatch = rest.match(bullet)
  if (bulletMatch) rest = rest.slice(bulletMatch[0].length).trim()
  const unformatted = rest.replace(/^[*_~]+(?=\d)/, '')
  const keycap = unformatted.match(keycapNumber)
  if (keycap) return { marker: 'numbered', rest: unformatted.slice(keycap[0].length).replace(/^\s*[.):\-]?\s*/, '') }
  const number = unformatted.match(numbered)
  if (number) return { marker: 'numbered', rest: unformatted.slice(number[0].length).replace(/^[*_]+(?=\s|$)/, '').trim() }
  return { marker: bulletMatch ? 'bullet' : null, rest }
}

type Cleaned = { name: string; note?: string; plusOnes: number; out: boolean } | { empty: true } | { unreadable: true }

function cleanName(text: string): Cleaned {
  let rest = text
  const out = /[❌✖✗]/u.test(rest) || /^\s*~[^~]+~/.test(rest)
  const notes: string[] = []
  rest = rest.replace(/[([]([^)\]]*)[)\]]/g, (_, inner: string) => { if (inner.trim()) notes.push(inner.trim()); return ' ' })
  let plusOnes = 0
  rest = rest.replace(/(?:^|\s)\+\s?(\d)\b/g, (_, count: string) => { plusOnes += Number(count); return ' ' })
  rest = rest.replace(emoji, ' ').replace(/[✅✔☑❌✖✗]/gu, ' ').replace(/[*_~]/g, ' ')
  const separator = rest.match(/\s[-–—]\s|:\s|,\s|\s\/\s/)
  if (separator?.index !== undefined) {
    const note = rest.slice(separator.index + separator[0].length).replace(/\s+/g, ' ').trim()
    if (note) notes.push(note)
    rest = rest.slice(0, separator.index)
  }
  rest = rest.replace(/^@/, '').replace(/\s+/g, ' ').replace(/^[\s.,;:!?¡¿\-–—'"]+|[\s.,;:!?¡¿\-–—'"]+$/g, '').trim()
  // Keep the dot of a trailing initial ("Juan P."), it is part of how people write it.
  if (/\s\p{L}$/u.test(rest) && /\s\p{L}\.(?:[\s,;:!?)\]]|$)/u.test(text)) rest += '.'
  if (!rest && !notes.length) return { empty: true }
  if (!/\p{L}/u.test(rest) || rest.length > listNameMaxLength) return { unreadable: true }
  return { name: tidyCase(rest), note: notes.length ? notes.join(' · ') : undefined, plusOnes: Math.min(plusOnes, maxPlusOnes), out }
}

const sectionHeading = (text: string): ListSection | null => {
  const words = normalizePlayerName(text.replace(emoji, ' '))
  if (reserveHeading.test(words)) return 'reserve'
  if (outHeading.test(words)) return 'out'
  return null
}

const looksLikeHeader = (text: string) =>
  /:\s*$/.test(text.replace(/[*_~\s]+$/, '')) || /\d/.test(text) || headerWords.test(normalizePlayerName(text))

export function parseWhatsAppList(text: string): ParsedList {
  const lines = text.split(/\r?\n/)
  const stripped = lines.map(stripMarker)
  const hasMarkers = stripped.some(({ marker }) => marker !== null)
  const parsed: ParsedList = { entries: [], skipped: [] }
  const firstByName = new Map<string, string>()
  let section: ListSection = 'main'

  lines.forEach((raw, index) => {
    const line = index + 1
    if (!raw.trim()) return
    const { marker, rest } = stripped[index]!
    if (!marker) {
      const heading = sectionHeading(rest)
      if (heading && rest.replace(emoji, '').trim().split(/\s+/).length <= 5) { section = heading; parsed.skipped.push({ line, raw, reason: 'section' }); return }
      if (hasMarkers || looksLikeHeader(rest)) { parsed.skipped.push({ line, raw, reason: 'header' }); return }
    }
    const cleaned = cleanName(rest)
    if ('empty' in cleaned) { parsed.skipped.push({ line, raw, reason: 'empty-slot' }); return }
    if ('unreadable' in cleaned) { parsed.skipped.push({ line, raw, reason: 'unreadable' }); return }
    const add = (entry: Omit<ListEntry, 'normalized' | 'duplicateOf'>) => {
      const normalized = normalizePlayerName(entry.name)
      const first = firstByName.get(normalized)
      if (!first) firstByName.set(normalized, entry.key)
      parsed.entries.push({ ...entry, normalized, ...(first ? { duplicateOf: first } : {}) })
    }
    const entrySection: ListSection = cleaned.out ? 'out' : section
    add({ key: `l${line}`, line, raw, name: cleaned.name, section: entrySection, ...(cleaned.note ? { note: cleaned.note } : {}) })
    for (let guest = 1; guest <= cleaned.plusOnes; guest++) {
      add({ key: `l${line}+${guest}`, line, raw, name: guest === 1 ? `Invitado de ${cleaned.name}` : `Invitado ${guest} de ${cleaned.name}`, section: entrySection, plusOneOf: cleaned.name })
    }
  })
  return parsed
}
