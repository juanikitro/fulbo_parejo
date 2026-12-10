type SharePlayer = { name: string; kind?: 'guest' | 'roster' }
type ShareTeam = {
  name: string
  players: readonly SharePlayer[]
}

export function formatMatchShareTitle(rosterName?: string) {
  return rosterName?.trim() || 'Partido armado'
}

export function formatShareMovement(offset: number | undefined) {
  if (!offset || !Number.isFinite(offset)) return null
  return { text: `${offset > 0 ? '↑ +' : '↓ -'}${Math.abs(offset).toFixed(2)}`, color: offset > 0 ? '#9fdf76' : '#ff9c8e' }
}

export function formatSharedPlayerName(player: SharePlayer) {
  return player.kind === 'guest' ? `${player.name} (invitado)` : player.name
}

export function formatMatchShareText(teamOne: ShareTeam, teamTwo: ShareTeam, unassigned?: SharePlayer) {
  const formatTeam = (team: ShareTeam) => `${team.name}\n${team.players.map((player) => `• ${formatSharedPlayerName(player)}`).join('\n')}`
  return `${formatTeam(teamOne)}\n\nVS\n\n${formatTeam(teamTwo)}${unassigned ? `\n\nSin asignar: ${formatSharedPlayerName(unassigned)}` : ''}`
}
