import { assignLineups } from '../domain/lineup'
import { isGoalkeeper, operationalRating, type Player, type Position } from '../domain/types'
import { formatSharedPlayerName } from './matchShare'

// Where each player stands on the board: shared by the app's pitch and the shared match image.
export const pitchLayout: Record<Position, { left: number; top: number }> = {
  PO: { left: 50, top: 90 },
  DFI: { left: 18, top: 68 }, DFC: { left: 50, top: 68 }, DFD: { left: 82, top: 68 },
  MI: { left: 18, top: 46 }, MC: { left: 50, top: 46 }, MD: { left: 82, top: 46 },
  EI: { left: 18, top: 24 }, DC: { left: 50, top: 24 }, ED: { left: 82, top: 24 },
}

export type PitchPlayer = Pick<Player, 'id' | 'name' | 'icon' | 'color' | 'preferredPosition'> & { secondaryPosition?: Position; kind?: 'guest' | 'roster' }
export type PitchTeam = { name: string; players: readonly PitchPlayer[]; operationalRating?: number }
export type PitchSpot = PitchPlayer & { position?: Position; secondary: boolean }

// Places each player in the role the matcher fields: primary position, or secondary when it evens the match.
export function pitchLineup(team: PitchTeam, opponent: PitchTeam): PitchSpot[] {
  const members = ({ players }: PitchTeam) => players.map((player) =>
    ({ ...player, rating: 'baseRating' in player ? operationalRating(player as Player) : undefined }))
  const { lineups: [lineup] } = assignLineups(members(team), members(opponent))
  return team.players.map((player, index) => ({ ...player, position: lineup[index]?.position, secondary: lineup[index]?.source === 'secondary' }))
    .sort((a, b) => Number(isGoalkeeper(b.position)) - Number(isGoalkeeper(a.position)))
}

export const pitchLabel = (player: PitchSpot) =>
  player.secondary && player.position ? `${formatSharedPlayerName(player)} (${player.position})` : formatSharedPlayerName(player)

export function pitchCoordinates(player: PitchSpot, players: PitchSpot[]) {
  const layout = player.position ? pitchLayout[player.position] : { left: 50, top: 50 }
  const matching = players.filter((entry) => entry.position === player.position)
  const offset = (matching.findIndex((entry) => entry.id === player.id) - (matching.length - 1) / 2) * 14
  return { left: Math.min(90, Math.max(10, layout.left + offset)), top: layout.top }
}
