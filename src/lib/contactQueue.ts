/** Queue of names picked with the Contact Picker; the player form opens once per name. */

export type ContactQueue = { readonly names: readonly string[]; readonly index: number }

export function createContactQueue(rawNames: readonly string[]): ContactQueue | null {
  const seen = new Set<string>()
  const names = rawNames.map((name) => name.trim().replace(/\s+/g, ' ')).filter((name) => {
    const key = name.toLocaleLowerCase('es-AR')
    if (!name || seen.has(key)) return false
    seen.add(key)
    return true
  })
  return names.length ? { names, index: 0 } : null
}

export const currentContact = (queue: ContactQueue) => queue.names[queue.index] ?? null

/** Returns `null` after the last name. */
export const advanceContactQueue = (queue: ContactQueue): ContactQueue | null =>
  queue.index + 1 < queue.names.length ? { names: queue.names, index: queue.index + 1 } : null

export const contactQueueProgress = (queue: ContactQueue) => ({ position: queue.index + 1, total: queue.names.length })

type ContactsEnv = { navigator?: object; window?: object }
type ContactsNavigator = { contacts?: { select(properties: string[], options?: { multiple?: boolean }): Promise<Array<{ name?: string[] }>> } }

export const contactsSupported = (env: ContactsEnv = { navigator: typeof navigator === 'undefined' ? undefined : navigator, window: typeof window === 'undefined' ? undefined : window }) =>
  Boolean(env.navigator && 'contacts' in env.navigator && env.window && 'ContactsManager' in env.window)

/** Opens the system picker. A cancelled picker or a denied permission resolves to an empty list. */
export async function pickContactNames(): Promise<string[]> {
  const contacts = (navigator as ContactsNavigator).contacts
  if (!contacts) return []
  try {
    const picked = await contacts.select(['name'], { multiple: true })
    return picked.flatMap((contact) => contact.name?.[0] ? [contact.name[0]] : [])
  } catch { return [] }
}
