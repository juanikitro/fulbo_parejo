import { operationalRating, type MatchProposal, type Player, type Team } from './types'

export type DraftTeam = 'teamOne' | 'teamTwo'
export type TeamAssignments = ReadonlyMap<string, DraftTeam>
export const noTeamAssignments: TeamAssignments = new Map()

export class TeamAssignmentError extends Error {
  constructor(readonly code: 'player-unavailable' | 'invalid-roster' | 'team-capacity', message: string) {
    super(message)
  }
}

export function validateTeamAssignments(
  players: readonly Pick<Player, 'id'>[], assignments: TeamAssignments, participantCount = players.length,
) {
  const playerIds = new Set(players.map(({ id }) => id))
  if (playerIds.size !== players.length) {
    throw new TeamAssignmentError('invalid-roster', 'Hay jugadores repetidos en la convocatoria. Revisá la lista antes de armar los equipos.')
  }
  const counts = { teamOne: 0, teamTwo: 0 }
  for (const [id, team] of assignments) {
    if (!playerIds.has(id)) {
      throw new TeamAssignmentError('player-unavailable', 'Un jugador fijado ya no está convocado. Volvé a convocarlo o quitá su asignación.')
    }
    counts[team] += 1
  }
  const capacity = Math.floor(participantCount / 2)
  for (const team of ['teamOne', 'teamTwo'] as const) {
    if (counts[team] > capacity) {
      const name = team === 'teamOne' ? 'Claro' : 'Oscuro'
      throw new TeamAssignmentError('team-capacity', `Equipo ${name}: hay ${counts[team]} jugadores fijados y solo ${capacity} lugares. Quitá o cambiá alguna asignación.`)
    }
  }
}

export function swapDraftPlayers(
  proposal: MatchProposal, oneId: string, twoId: string, assignments: TeamAssignments = noTeamAssignments,
): MatchProposal | null {
  if (assignments.has(oneId) || assignments.has(twoId)) return null
  const onePlayer = proposal.teamOne.players.find(({ id }) => id === oneId)
  const twoPlayer = proposal.teamTwo.players.find(({ id }) => id === twoId)
  if (!onePlayer || !twoPlayer) return null

  const replace = (team: Team, currentId: string, replacement: Player): Team => {
    const players = team.players.map((player) => player.id === currentId ? replacement : player)
    return { ...team, players, operationalRating: players.reduce((sum, player) => sum + operationalRating(player), 0) }
  }
  const teamOne = replace(proposal.teamOne, oneId, twoPlayer)
  const teamTwo = replace(proposal.teamTwo, twoId, onePlayer)
  return { ...proposal, teamOne, teamTwo, balanceGap: Math.abs(teamOne.operationalRating - teamTwo.operationalRating) }
}
