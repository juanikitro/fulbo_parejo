import type { MatchProposal, Player } from './types'

export type MatchGuest = {
  kind: 'guest'
  id: `guest:${string}`
  name: string
  icon: string
  color: string
}

type RosterDisplayPlayer = Pick<Player, 'id' | 'name' | 'icon' | 'color' | 'preferredPosition'> & { kind: 'roster' }
export type MatchDisplayPlayer = MatchGuest | RosterDisplayPlayer
export type GuestMatchTeam = { name: string; players: MatchDisplayPlayer[] }
export type GuestMatchProposal = {
  kind: 'guest-match'
  teamOne: GuestMatchTeam
  teamTwo: GuestMatchTeam
  unassigned?: MatchDisplayPlayer
}

type ReferenceTeam = { name: string; ids: readonly string[] }
export type GuestMatchPlanner = (roster: readonly Player[], guests: readonly MatchGuest[]) => {
  teamOne: ReferenceTeam
  teamTwo: ReferenceTeam
  unassignedId?: string
}

export const guestNameMaxLength = 60

export function addMatchGuest(
  guests: MatchGuest[],
  name: string,
  newId: () => string = () => crypto.randomUUID(),
): MatchGuest[] {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > guestNameMaxLength) return guests
  const id = `guest:${newId()}` as const
  if (guests.some((guest) => guest.id === id)) return guests
  return [...guests, { kind: 'guest', id, name: trimmed, icon: '👤', color: '#d9d4bf' }]
}

export function createGuestMatchProposal(
  roster: readonly Player[],
  guests: readonly MatchGuest[],
  plan: GuestMatchPlanner,
): GuestMatchProposal {
  const participants = new Map<string, MatchDisplayPlayer>()
  for (const { id, name, icon, color, preferredPosition } of roster) {
    participants.set(id, { kind: 'roster', id, name, icon, color, ...(preferredPosition ? { preferredPosition } : {}) })
  }
  for (const { id, name, icon, color } of guests) participants.set(id, { kind: 'guest', id, name, icon, color })
  if (!guests.length || participants.size !== roster.length + guests.length) throw new Error('La convocatoria de invitados no es válida.')

  const { teamOne, teamTwo, unassignedId } = plan(roster, guests)
  const use = (id: string) => {
    const participant = participants.get(id)
    if (!participant) throw new Error('El armado repitió o incluyó a alguien que no estaba convocado.')
    participants.delete(id)
    return participant
  }
  if (!teamOne.ids.length || teamOne.ids.length !== teamTwo.ids.length) throw new Error('El armado no devolvió dos equipos del mismo tamaño.')
  const proposal: GuestMatchProposal = {
    kind: 'guest-match',
    teamOne: { name: teamOne.name, players: teamOne.ids.map(use) },
    teamTwo: { name: teamTwo.name, players: teamTwo.ids.map(use) },
    unassigned: unassignedId === undefined ? undefined : use(unassignedId),
  }
  if (participants.size) throw new Error('El armado dejó afuera a alguien que estaba convocado.')
  return proposal
}

export function canRecordMatchProposal(
  proposal: MatchProposal | GuestMatchProposal | null,
): proposal is MatchProposal {
  return proposal !== null && !('kind' in proposal)
}
