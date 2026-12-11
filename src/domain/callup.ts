import { isGoalkeeper, positionLine, type Player, type PositionLine } from './types'

type CallupPositionGroup = { label: string; line?: PositionLine }

/** `secondary` marks a player listed under a line only through their secondary position. */
export type CallupEntry = { player: Player; secondary: boolean }

const callupPositionGroups: CallupPositionGroup[] = [
  { label: 'Porteros', line: 'goalkeeper' },
  { label: 'Defensores', line: 'defence' },
  { label: 'Mediocampistas', line: 'midfield' },
  { label: 'Delanteros', line: 'attack' },
  { label: 'Sin posición' },
]

const inLine = (player: Player, line: PositionLine | undefined) =>
  line ? player.preferredPosition !== undefined && positionLine[player.preferredPosition] === line : !player.preferredPosition

/**
 * Groups the callup by primary position line. Players whose secondary position is goalkeeper
 * are also listed at the end of the goalkeeper line, so a match without a real keeper can
 * still pick a stand-in from there; selection is by player id, so both chips stay in sync.
 */
export function groupCallupPlayers(players: Player[]) {
  return callupPositionGroups.map((group) => {
    const entries: CallupEntry[] = players.filter((player) => inLine(player, group.line)).map((player) => ({ player, secondary: false }))
    if (group.line === 'goalkeeper') {
      entries.push(...players
        .filter((player) => !isGoalkeeper(player.preferredPosition) && isGoalkeeper(player.secondaryPosition))
        .map((player) => ({ player, secondary: true })))
    }
    return { ...group, entries }
  }).filter((group) => group.entries.length)
}
