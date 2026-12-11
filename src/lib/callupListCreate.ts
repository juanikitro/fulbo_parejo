import { playerColors, playerIcons } from '../data/catalog'
import type { ApplyPlan } from '../domain/callupListReview'
import { parseRatingOverride } from '../domain/callupListReview'
import { priorFromNumber, type PriorConfidence } from '../domain/initialRating'
import type { Player } from '../domain/types'

export type NewPlayerDefaults = { rating: number; confidence: PriorConfidence; scale: number; rosterSize: number }
export type NewPlayer = Omit<Player, 'id' | 'archived'>

/** Same starting point the player editor's "Número" mode gives: learned = base = seed = prior mean. */
export function listedPlayerDraft(create: ApplyPlan['creates'][number], index: number, defaults: NewPlayerDefaults): NewPlayer {
  const override = parseRatingOverride(create.rating, defaults.scale)
  if (override === 'invalid') throw new Error(`La media de ${create.name} no es válida.`)
  const prior = priorFromNumber(override ?? defaults.rating, defaults.confidence, defaults.scale)
  const slot = defaults.rosterSize + index
  return {
    name: create.name,
    baseRating: prior.mean, learnedRating: prior.mean, eloSeed: prior.mean, priorSd: prior.sd, ratingSd: prior.sd,
    ...(create.position ? { preferredPosition: create.position } : {}),
    icon: playerIcons[slot % playerIcons.length]!,
    color: playerColors[slot % playerColors.length]!,
  }
}

export type CreateOutcome = { created: Map<string, Player>; failed: Map<string, string> }

/** Creates one by one so a failure keeps the players already created and reports the rest by list key. */
export async function createListedPlayers(
  creates: ApplyPlan['creates'],
  defaults: NewPlayerDefaults,
  createPlayer: (player: NewPlayer) => Promise<Player>,
): Promise<CreateOutcome> {
  const outcome: CreateOutcome = { created: new Map(), failed: new Map() }
  for (const [index, create] of creates.entries()) {
    try { outcome.created.set(create.key, await createPlayer(listedPlayerDraft(create, index, defaults))) }
    catch (error) { outcome.failed.set(create.key, error instanceof Error && error.message ? error.message : 'No se pudo crear el jugador.') }
  }
  return outcome
}
