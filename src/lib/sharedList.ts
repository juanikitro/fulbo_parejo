/** Turns text shared from a chat (a WhatsApp attendance list) into names and matches them to roster players. */

const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()

const emoji = /[\p{Extended_Pictographic}️‍⃣]/gu
const notComing = /❌|✖|🚫|\(\s*no\s*\)|\bno\s+voy\b|\bno\s+puedo\b|\bno\s+va\b|(?:^|[\s\-–:])no\s*$/iu
const leadingMark = /^\s*(?:[-*•·>]+|\d+\s*[.)\-:]?)\s*/u
const comingTag = /\s*[-–(]?\s*\b(?:voy|va|si|sí)\b\s*\)?\s*$/iu

/** Names marked as not coming are excluded; duplicates (ignoring case and accents) are removed. */
export function parseSharedList(text: string): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  for (const raw of text.split(/\r?\n|[,;]/)) {
    const line = raw.trim()
    if (!line || line.endsWith(':') || /https?:\/\//i.test(line) || notComing.test(line)) continue
    const name = line.replace(emoji, ' ').replace(leadingMark, '').replace(comingTag, '').replace(/\([^)]*\)/g, ' ').replace(/[\s.:\-–]+$/u, '').replace(/\s+/g, ' ').trim()
    const key = normalize(name)
    if (!key || !/[a-zñ]/.test(key) || name.length > 40 || seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}

type Named = { id: string; name: string }

export function matchSharedNames(names: readonly string[], players: readonly Named[]): { matchedIds: string[]; unmatched: string[] } {
  const known = players.map((player) => ({ id: player.id, key: normalize(player.name) }))
  const firstWord = (key: string) => key.split(' ')[0]!
  const matchedIds: string[] = []
  const unmatched: string[] = []
  for (const name of names) {
    const key = normalize(name)
    // Each stage is tried in order; the first stage with candidates decides, and more than one candidate is ambiguous.
    const stages = [
      (p: { key: string }) => p.key === key,
      (p: { key: string }) => key.length >= 2 && p.key.startsWith(key),
      (p: { key: string }) => firstWord(p.key) === key,
      (p: { key: string }) => p.key === firstWord(key),
    ]
    let found: string | null = null
    for (const stage of stages) {
      const candidates = known.filter(stage)
      if (candidates.length === 0) continue
      if (candidates.length === 1) found = candidates[0]!.id
      break
    }
    if (found === null) unmatched.push(name)
    else if (!matchedIds.includes(found)) matchedIds.push(found)
  }
  return { matchedIds, unmatched }
}
