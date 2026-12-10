export type SubstitutionSlot = { playerId: string; team: 1 | 2; ordinal: number; originalPlayerId: string }
export type SubstitutionPlayer = { id: string; name: string; active: boolean }
export type HistoricalSubstitution = { outgoingPlayerId: string; incomingPlayerId: string; team: 1 | 2; ordinal: number }

export function availableReplacementPlayers(slots: SubstitutionSlot[], players: SubstitutionPlayer[], unassignedPlayerId: string | null, drafts: ReadonlyMap<string, string>, outgoingPlayerId: string): string[] {
  const slot = slots.find((candidate) => candidate.playerId === outgoingPlayerId)
  if (!slot) return []
  const occupied = new Set(slots.map(({ playerId }) => playerId))
  const incoming = new Set([...drafts].filter(([outgoing]) => outgoing !== outgoingPlayerId).map(([, playerId]) => playerId))
  const originalIds = new Set(slots.map(({ originalPlayerId }) => originalPlayerId))
  const eligible = players.filter((player) => {
    if (!player.active || (occupied.has(player.id) && !(drafts.has(outgoingPlayerId) && player.id === outgoingPlayerId)) || incoming.has(player.id)) return false
    return !originalIds.has(player.id) || player.id === slot.originalPlayerId
  }).map(({ id }) => id)
  if (unassignedPlayerId && !occupied.has(unassignedPlayerId) && !incoming.has(unassignedPlayerId)
    && (!originalIds.has(unassignedPlayerId) || unassignedPlayerId === slot.originalPlayerId)
    && players.some((player) => player.id === unassignedPlayerId && player.active)) eligible.push(unassignedPlayerId)
  return [...new Set(eligible)].sort()
}

export function buildSubstitutionDraft(slots: Array<Pick<SubstitutionSlot, 'playerId' | 'team' | 'ordinal'>>, drafts: ReadonlyMap<string, string>): HistoricalSubstitution[] {
  return slots.flatMap((slot) => {
    const incomingPlayerId = drafts.get(slot.playerId)
    return incomingPlayerId && incomingPlayerId !== slot.playerId
      ? [{ outgoingPlayerId: slot.playerId, incomingPlayerId, team: slot.team, ordinal: slot.ordinal }]
      : []
  })
}
