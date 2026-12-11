import { playerColors, playerIcons } from '../data/catalog'
import { demoPlayers } from '../data/demoPlayers'
import { inferRatingScale } from '../domain/elo'
import { defaultPriorSd } from '../domain/initialRating'
import type { Player } from '../domain/types'
import { browserStorage, createDemoRepository, type DemoStorage } from './demoRepository'

// Guest mode: production visitors try the app on a roster kept only in this browser.
export const GUEST_USER_ID = 'guest-user'
export const GUEST_ROSTER_ID = 'guest-roster'
export const GUEST_ROSTER_NAME = 'Plantel de prueba'
export const GUEST_ROSTER_KEY = 'fulbo-parejo:guest-roster'
const GUEST_MODE_KEY = 'fulbo-parejo:guest-mode'
const LOGIN_REQUIRED = 'Entrá con Google para guardar resultados, compartir el plantel o crear más planteles.'

export type GuestRepository = ReturnType<typeof createGuestRepository>

export const createGuestRepository = (storage: DemoStorage = browserStorage()) => createDemoRepository(storage, {
  storageKey: GUEST_ROSTER_KEY,
  seed: 'empty',
  rosterId: GUEST_ROSTER_ID,
  rosterName: GUEST_ROSTER_NAME,
  userId: GUEST_USER_ID,
  unavailableMessage: LOGIN_REQUIRED,
})

export function readGuestMode(storage: DemoStorage = browserStorage()) {
  try { return storage.getItem(GUEST_MODE_KEY) === 'on' } catch { return false }
}

export function writeGuestMode(storage: DemoStorage, on: boolean) {
  try {
    if (on) storage.setItem(GUEST_MODE_KEY, 'on')
    else if (storage.removeItem) storage.removeItem(GUEST_MODE_KEY)
    else storage.setItem(GUEST_MODE_KEY, 'off')
  } catch { /* Guest mode then lasts for this page only. */ }
}

const MAX_NAME_LENGTH = 80

/** Names pasted or typed one per line (or comma separated); list bullets and numbering are ignored. */
export function parsePlayerNames(text: string, existingNames: readonly string[] = []) {
  const seen = new Set(existingNames.map((name) => name.trim().toLocaleLowerCase('es')))
  const names: string[] = []
  for (const raw of text.split(/[\n,;]+/)) {
    const name = raw.replace(/^\s*(?:[-*•·]|\d+[.)-])\s*/, '').trim().slice(0, MAX_NAME_LENGTH)
    const key = name.toLocaleLowerCase('es')
    if (!name || seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}

const round2 = (value: number) => Math.round(value * 100) / 100

/** New players for a quick add: everyone starts at the roster mean with the default uncertainty. */
export function guestPlayersFromNames(names: readonly string[], roster: readonly Player[]): Omit<Player, 'id' | 'archived'>[] {
  const active = roster.filter((player) => !player.archived)
  const scale = active.length ? inferRatingScale(active) : 100
  const mean = active.length ? round2(active.reduce((sum, player) => sum + player.learnedRating, 0) / active.length) : scale / 2
  const sd = defaultPriorSd(scale)
  return names.map((name, index) => {
    const slot = roster.length + index
    return {
      name, baseRating: mean, learnedRating: mean, eloSeed: mean, priorSd: sd, ratingSd: sd,
      icon: playerIcons[(slot * 7) % playerIcons.length]!, color: playerColors[slot % playerColors.length]!,
    }
  })
}

/** The demo players on the 0-100 scale new accounts use, with fresh ids. */
export const sampleGuestPlayers = (): Player[] => demoPlayers.map((player, index) => ({
  ...player,
  id: `sample-${index + 1}`,
  baseRating: player.baseRating * 10,
  learnedRating: round2(player.learnedRating * 10),
  eloSeed: player.eloSeed * 10,
  priorSd: (player.priorSd ?? 1) * 10,
  ratingSd: round2((player.ratingSd ?? player.priorSd ?? 1) * 10),
}))

let shared: GuestRepository | null = null
/** The one guest roster of this browser tab. */
export const browserGuestRepository = () => shared ??= createGuestRepository()
