export const positions = ['PO', 'DFI', 'DFC', 'DFD', 'MC', 'MD', 'MI', 'DC', 'EI', 'ED'] as const
export type Position = (typeof positions)[number]
export type PositionLine = 'goalkeeper' | 'defence' | 'midfield' | 'attack'

export const positionLine: Record<Position, PositionLine> = {
  PO: 'goalkeeper',
  DFI: 'defence',
  DFC: 'defence',
  DFD: 'defence',
  MC: 'midfield',
  MD: 'midfield',
  MI: 'midfield',
  DC: 'attack',
  EI: 'attack',
  ED: 'attack',
}

export const isGoalkeeper = (position: Position | undefined) => position === 'PO'

export type Player = {
  id: string
  name: string
  baseRating: number
  learnedRating: number
  eloSeed: number
  priorSd?: number
  ratingSd?: number
  preferredPosition?: Position
  secondaryPosition?: Position
  icon: string
  color: string
  archived?: boolean
}

export type Team = {
  name: string
  players: Player[]
  operationalRating: number
}

export type MatchProposal = {
  teamOne: Team
  teamTwo: Team
  unassigned?: Player
  balanceGap: number
  goalkeeperCompensation: number
  positionPenalty: number
  optimizationEvidence?: {
    arrangementKey: string
    positionChangedArrangement: boolean
    chemistryChangedArrangement: boolean
  }
}

// The learned rating is the posterior mean, so it is already the rating that counts.
export const operationalRating = (player: Player) => player.learnedRating
