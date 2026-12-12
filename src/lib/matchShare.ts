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

// `header` is the optional venue/time line ("El Globito · 21hs · Jueves 12/12"); `link` the public match page.
export function formatMatchShareText(teamOne: ShareTeam, teamTwo: ShareTeam, unassigned?: SharePlayer, extras: { header?: string; link?: string; hype?: string | null } = {}) {
  const formatTeam = (team: ShareTeam) => `${team.name}\n${team.players.map((player) => `• ${formatSharedPlayerName(player)}`).join('\n')}`
  const lineup = `${formatTeam(teamOne)}\n\nVS\n\n${formatTeam(teamTwo)}${unassigned ? `\n\nSin asignar: ${formatSharedPlayerName(unassigned)}` : ''}`
  return `${extras.header ? `${extras.header}\n\n` : ''}${lineup}${extras.hype ? `\n\n🔥 ${extras.hype}` : ''}${extras.link ? `\n\nMirá el partido: ${extras.link}` : ''}`
}
