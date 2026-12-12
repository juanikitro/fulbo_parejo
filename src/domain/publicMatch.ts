import { CHEMISTRY_CONFIDENCE_MATCHES, type ChemistryPair } from './chemistry'
import { assignLineups } from './lineup'
import type { GuestMatchProposal, MatchDisplayPlayer } from './matchGuests'
import type { MatchForecast } from './ratingExplanation'
import { operationalRating, positionLine, type MatchProposal, type Player, type Position, type PositionLine } from './types'

// The public match page shows a frozen snapshot: names, visual identity and assigned positions.
// It never carries ids, ratings or anything else from the roster (see docs/plans/2026-12-11-public-match-page-design.md).
export type PublicPlayer = { name: string; icon: string; color: string; position: Position | null; secondary: boolean; guest: boolean }
export type PublicTeam = { name: string; players: PublicPlayer[] }
export type PublicLineup = { teams: [PublicTeam, PublicTeam]; unassigned: PublicPlayer | null }
export type MatchVerdict = 'calcado' | 'parejo' | 'picante'
export type Partnership = [string, string] | null
/** Who arrives as favourite, as closed categories only: the public link never carries numbers. */
export type FavouriteEdge = 'leve' | 'claro' | 'amplio'
export type Favourite = { team: 0 | 1; edge: FavouriteEdge }
/** favourite is absent on links created before it existed; null means no favourite. */
export type PublicReading = { verdict: MatchVerdict; partnerships: [Partnership, Partnership]; favourite?: Favourite | null }
export type MatchDetails = { venue: string; date: string; time: string }
export type PublicMatch = {
  venue: string | null
  kickoffDate: string | null
  kickoffTime: string | null
  lineup: PublicLineup
  reading: PublicReading
  expiresAt: string
}

type SourceProposal = MatchProposal | GuestMatchProposal
type SourcePlayer = Player | MatchDisplayPlayer

const lineOrder: Record<PositionLine, number> = { goalkeeper: 0, defence: 1, midfield: 2, attack: 3 }
const byLineThenName = (a: PublicPlayer, b: PublicPlayer) =>
  (a.position ? lineOrder[positionLine[a.position]] : 4) - (b.position ? lineOrder[positionLine[b.position]] : 4)
  || a.name.localeCompare(b.name, 'es')

const isRated = (player: SourcePlayer): player is Player => 'learnedRating' in player
const lineupMember = (player: SourcePlayer) => ({
  preferredPosition: 'preferredPosition' in player ? player.preferredPosition : undefined,
  secondaryPosition: 'secondaryPosition' in player ? player.secondaryPosition : undefined,
  rating: isRated(player) ? operationalRating(player) : undefined,
})
const publicPlayer = (player: SourcePlayer, position: Position | null = null, secondary = false): PublicPlayer => ({
  name: player.name, icon: player.icon, color: player.color, position, secondary,
  guest: 'kind' in player && player.kind === 'guest',
})

// Positions are the roles the matcher fields (the same rule as the app's pitch); the order is by line
// and name so the snapshot never reveals how the players rank.
export function buildPublicLineup(proposal: SourceProposal): PublicLineup {
  const one: readonly SourcePlayer[] = proposal.teamOne.players
  const two: readonly SourcePlayer[] = proposal.teamTwo.players
  const { lineups } = assignLineups(one.map(lineupMember), two.map(lineupMember))
  const team = (name: string, players: readonly SourcePlayer[], side: 0 | 1): PublicTeam => ({
    name,
    players: players.map((player, index) => {
      const role = lineups[side][index]
      return publicPlayer(player, role?.position ?? null, role?.source === 'secondary')
    }).sort(byLineThenName),
  })
  return {
    teams: [team(proposal.teamOne.name, one, 0), team(proposal.teamTwo.name, two, 1)],
    unassigned: proposal.unassigned ? publicPlayer(proposal.unassigned) : null,
  }
}

// Gap of the summed ratings per player of the larger team. Thresholds are on the 0-100 scale.
export function verdictFromGap(gap: number, teamSize: number): MatchVerdict {
  const perPlayer = gap / Math.max(1, teamSize)
  return perPlayer < 0.75 ? 'calcado' : perPlayer < 2.5 ? 'parejo' : 'picante'
}

function partnership(players: readonly SourcePlayer[], pairs: readonly ChemistryPair[]): Partnership {
  const names = new Map(players.filter(isRated).map(({ id, name }) => [id, name]))
  const best = pairs
    .filter(({ playerIds: [a, b], score, matches }) => names.has(a) && names.has(b) && score > 0 && matches >= CHEMISTRY_CONFIDENCE_MATCHES)
    .sort((x, y) => y.score - x.score || y.matches - x.matches)[0]
  if (!best) return null
  const [first, second] = best.playerIds.map((id) => names.get(id)!).sort((a, b) => a.localeCompare(b, 'es'))
  return [first, second]
}

// Expected margin in goals. The first cut, 2.5 rating points per player (0.375 goals), is the one that
// separates "parejo" from "picante", so a favourite never contradicts the verdict copy.
const FAVOURITE_CUTS: readonly [number, FavouriteEdge][] = [[2, 'amplio'], [1, 'claro'], [0.375, 'leve']]
const ROUNDING = 1e-9

export function favouriteFromForecast(forecast: MatchForecast | null): Favourite | null {
  if (!forecast) return null
  const margin = Math.abs(forecast.expectedMargin)
  const edge = FAVOURITE_CUTS.find(([cut]) => margin >= cut - ROUNDING)?.[1]
  return edge ? { team: forecast.expectedMargin > 0 ? 0 : 1, edge } : null
}

const hypeCopy: Record<FavouriteEdge, (favourite: string, underdog: string) => string> = {
  leve: (fav, dog) => `${fav} llega con un toque de ventaja en los papeles… pero los papeles no juegan. ${dog} huele el batacazo.`,
  claro: (fav, dog) => `${fav} llega con chapa de favorito. ${dog} sale a romper el pronóstico y a callar bocas.`,
  amplio: (fav, dog) => `${fav} es candidato firme. Si ${dog} da el golpe, es el batacazo del año.`,
}

/** The spicy line about the favourite, for the public page and the share text; null without a favourite. */
export function favouriteHype(names: readonly [string, string], favourite: Favourite | null | undefined) {
  return favourite ? hypeCopy[favourite.edge](names[favourite.team], names[favourite.team === 0 ? 1 : 0]) : null
}

/** forecast: pass it (null when unknown) to record the favourite; omit it for the previous two-field reading. */
export function buildPublicReading(proposal: SourceProposal, pairs: readonly ChemistryPair[], forecast?: MatchForecast | null): PublicReading {
  const verdict = 'balanceGap' in proposal
    ? verdictFromGap(proposal.balanceGap, Math.max(proposal.teamOne.players.length, proposal.teamTwo.players.length))
    : 'parejo'
  const players = (team: { players: readonly SourcePlayer[] }) => team.players
  const reading: PublicReading = { verdict, partnerships: [partnership(players(proposal.teamOne), pairs), partnership(players(proposal.teamTwo), pairs)] }
  return forecast === undefined ? reading : { ...reading, favourite: favouriteFromForecast(forecast) }
}

const weekdays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

export function formatKickoffTime(time: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim())
  if (!match) return ''
  return `${Number(match[1])}${match[2] === '00' ? '' : `:${match[2]}`}hs`
}

export function formatKickoffDate(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
  if (!match) return ''
  const value = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (value.getUTCDate() !== Number(match[3])) return ''
  return `${weekdays[value.getUTCDay()]} ${value.getUTCDate()}/${value.getUTCMonth() + 1}`
}

// "El Globito · 21hs · Jueves 12/12"; every part is optional.
export function formatMatchHeader({ venue, date, time }: MatchDetails) {
  return [venue.trim(), formatKickoffTime(time), formatKickoffDate(date)].filter(Boolean).join(' · ')
}

export type ReadingDuel = { title: string; line: string; one: PublicPlayer; two: PublicPlayer }
export type TeamReadingCopy = { trait: string; description: string; partnership: string | null }
export type ReadingCopy = { headline: string; tagline: string; forecast: string; duels: ReadingDuel[]; teams: [TeamReadingCopy, TeamReadingCopy] }

const verdictCopy: Record<MatchVerdict, Pick<ReadingCopy, 'headline' | 'tagline' | 'forecast'>> = {
  calcado: {
    headline: 'Partido calcado',
    tagline: 'El algoritmo probó cada combinación posible y no encontró un armado más parejo. Esto se define en la última pelota.',
    forecast: 'Pronóstico: un gol de diferencia, como mucho.',
  },
  parejo: {
    headline: 'Partido parejo',
    tagline: 'Equipos armados con lupa: nadie llega de favorito y cada pelota dividida vale oro.',
    forecast: 'Pronóstico: final abierto, se define en los detalles.',
  },
  picante: {
    headline: 'Partido picante',
    tagline: 'Dos estilos bien distintos frente a frente: el que imponga su juego se lo lleva.',
    forecast: 'Pronóstico: ida y vuelta de punta a punta.',
  },
}

// Central roles first, then name: duel picks come from positions only, never from ratings.
const centrality: Partial<Record<Position, number>> = { DC: 0, DFC: 0, MC: 0 }
const pick = (team: PublicTeam, line: PositionLine) => team.players
  .filter(({ position }) => position && positionLine[position] === line)
  .sort((a, b) => (centrality[a.position!] ?? 1) - (centrality[b.position!] ?? 1) || a.name.localeCompare(b.name, 'es'))[0]

function duels([one, two]: PublicLineup['teams']): ReadingDuel[] {
  const candidates: [string, string, PublicPlayer | undefined, PublicPlayer | undefined][] = [
    ['Choque en el área', 'Ataque contra defensa', pick(one, 'attack'), pick(two, 'defence')],
    ['Choque en el área', 'Ataque contra defensa', pick(two, 'attack'), pick(one, 'defence')],
    ['Mano a mano bajo los palos', 'Arquero contra arquero', pick(one, 'goalkeeper'), pick(two, 'goalkeeper')],
    ['La pelea por el medio', 'Mediocampo contra mediocampo', pick(one, 'midfield'), pick(two, 'midfield')],
  ]
  return candidates.flatMap(([title, line, a, b]) => a && b ? [{ title, line, one: a, two: b }] : []).slice(0, 3)
}

const traitCopy = {
  defence: ['Muralla atrás', 'Más gente en el fondo: entrarles va a costar caro.'],
  midfield: ['Dueños del medio', 'Superioridad en la mitad de la cancha para manejar los tiempos.'],
  attack: ['Pólvora arriba', 'Más nombres de ataque: si encuentran espacios, lastiman.'],
  goalkeeper: ['Arco asegurado', 'Arquero de oficio bajo los tres palos.'],
  mirror: ['Espejo táctico', 'Mismo dibujo que el rival, línea por línea: lo define la ejecución.'],
  balance: ['Equilibrio total', 'Orden de punta a punta, sin regalar ninguna zona.'],
} as const

function trait(team: PublicTeam, rival: PublicTeam): keyof typeof traitCopy {
  const count = ({ players }: PublicTeam, line: PositionLine) => players.filter(({ position }) => position && positionLine[position] === line).length
  const lines = ['goalkeeper', 'defence', 'midfield', 'attack'] as const
  if (team.players.some(({ position }) => position) && lines.every((line) => count(team, line) === count(rival, line))) return 'mirror'
  const edges = (['defence', 'midfield', 'attack'] as const).map((line) => [line, count(team, line) - count(rival, line)] as const)
  const [line, edge] = edges.reduce((best, entry) => entry[1] > best[1] ? entry : best)
  if (edge > 0) return line
  return count(team, 'goalkeeper') > count(rival, 'goalkeeper') ? 'goalkeeper' : 'balance'
}

export function describePublicReading(lineup: PublicLineup, reading: PublicReading): ReadingCopy {
  const [one, two] = lineup.teams
  const team = (own: PublicTeam, rival: PublicTeam, pair: Partnership): TeamReadingCopy => {
    const [label, description] = traitCopy[trait(own, rival)]
    return { trait: label, description, partnership: pair ? `Dupla con historia: ${pair[0]} y ${pair[1]} ya se conocen de memoria.` : null }
  }
  const hype = favouriteHype([one.name, two.name], reading.favourite)
  const verdict = verdictCopy[reading.verdict]
  return {
    ...verdict,
    // With a favourite, "nadie llega de favorito" would contradict the forecast line.
    ...(hype ? { tagline: reading.verdict === 'picante' ? verdict.tagline : 'Equipos armados con lupa, pero los papeles ya eligieron favorito.', forecast: `Pronóstico: ${hype}` } : {}),
    duels: duels(lineup.teams),
    teams: [team(one, two, reading.partnerships[0]), team(two, one, reading.partnerships[1])],
  }
}
