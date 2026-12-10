import type { PairChemistry } from './chemistry'
import type { GuestMatchPlanner, GuestMatchProposal, MatchDisplayPlayer } from './matchGuests'
import { createParticipantProposal } from './matchmaking'
import { noTeamAssignments, type TeamAssignments } from './teamAssignments'
import { operationalRating, type MatchProposal, type Player } from './types'

export function planGuestMatch(
  roster: Parameters<GuestMatchPlanner>[0],
  guests: Parameters<GuestMatchPlanner>[1],
  chemistry: PairChemistry,
  assignments: TeamAssignments = noTeamAssignments,
): ReturnType<GuestMatchPlanner> {
  const activeRoster = roster.filter((player) => !player.archived)
  const neutralWeight = activeRoster.length
    ? activeRoster.reduce((total, player) => total + operationalRating(player), 0) / activeRoster.length
    : undefined
  const { teamOne, teamTwo, unassigned } = createParticipantProposal([
    ...activeRoster.map((player) => ({ kind: 'roster' as const, player })),
    ...guests.map(({ id }) => ({ kind: 'guest' as const, id, neutralWeight })),
  ], chemistry, assignments)

  return {
    teamOne: { name: 'Equipo Claro', ids: teamOne.map(({ id }) => id) },
    teamTwo: { name: 'Equipo Oscuro', ids: teamTwo.map(({ id }) => id) },
    unassignedId: unassigned?.id,
  }
}

export function projectDraftShare(proposal: MatchProposal | GuestMatchProposal) {
  const player = (entry: Player | MatchDisplayPlayer) => ({
    id: entry.id,
    name: entry.name,
    icon: entry.icon,
    color: entry.color,
    ...('preferredPosition' in entry && entry.preferredPosition ? { preferredPosition: entry.preferredPosition } : {}),
    ...('kind' in entry ? { kind: entry.kind } : {}),
  })
  return {
    teamOne: { name: proposal.teamOne.name, players: proposal.teamOne.players.map(player) },
    teamTwo: { name: proposal.teamTwo.name, players: proposal.teamTwo.players.map(player) },
    unassigned: proposal.unassigned && player(proposal.unassigned),
  }
}
