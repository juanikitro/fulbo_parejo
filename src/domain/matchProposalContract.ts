import type { MatchProposal, Position } from './types'

export type ProposalPlayer = {
  id: string
  name: string
  icon: string
  color: string
  preferredPosition?: Position
}

export type PrivateProposal = {
  teamOne: string[]
  teamTwo: string[]
  unassigned: string | null
}

export function projectPrivateProposal(proposal: MatchProposal): PrivateProposal {
  // The matcher can return rating-ordered players and sides. Publish neither ordering.
  const one = proposal.teamOne.players.map(({ id }) => id).sort()
  const two = proposal.teamTwo.players.map(({ id }) => id).sort()
  const [teamOne, teamTwo] = one[0] < two[0] ? [one, two] : [two, one]
  return { teamOne, teamTwo, unassigned: proposal.unassigned?.id ?? null }
}

export function decodePrivateProposal(value: unknown, selected: readonly string[]): PrivateProposal {
  const invalid = () => new Error('La propuesta recibida no es válida.')
  if (!value || typeof value !== 'object') throw invalid()
  const row = value as Record<string, unknown>
  const { teamOne, teamTwo, unassigned } = row
  const isTeam = (team: unknown): team is string[] =>
    Array.isArray(team) && team.length > 0 && team.every((id) => typeof id === 'string')
  if (Object.keys(row).length !== 3 || !isTeam(teamOne) || !isTeam(teamTwo) ||
      teamOne.length !== teamTwo.length || (unassigned !== null && typeof unassigned !== 'string')) throw invalid()
  const ids = [...teamOne, ...teamTwo, ...(unassigned === null ? [] : [unassigned])]
  const requested = new Set(selected)
  if (requested.size !== selected.length || ids.length !== selected.length ||
      new Set(ids).size !== ids.length || !ids.every((id) => requested.has(id))) throw invalid()
  return { teamOne, teamTwo, unassigned }
}
