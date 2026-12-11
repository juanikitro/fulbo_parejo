import type { ChemistryMatch } from '../domain/chemistry'

/** Completed matches of the demo roster (ids of src/data/demoPlayers.ts), oldest first. */
export type DemoMatch = ChemistryMatch & { id: string; createdAt: string; goalDifference: number | null; goals?: Readonly<Record<string, number>> }

export const demoMatches: readonly DemoMatch[] = [
  { id: 'demo-match-1', createdAt: '2026-10-16T21:00:00Z', outcome: 'team_one', goalDifference: 2, teams: [['1', '5', '8', '9', '11'], ['2', '3', '4', '7', '12']], goals: { '1': 2, '5': 1 } },
  { id: 'demo-match-2', createdAt: '2026-10-23T21:00:00Z', outcome: 'team_two', goalDifference: 1, teams: [['2', '6', '7', '10', '4'], ['1', '3', '5', '9', '11']], goals: { '5': 1, '3': 1 } },
  { id: 'demo-match-3', createdAt: '2026-10-30T21:00:00Z', outcome: 'draw', goalDifference: null, teams: [['1', '2', '8', '12', '9'], ['3', '5', '6', '11', '4']] },
  { id: 'demo-match-4', createdAt: '2026-11-06T21:00:00Z', outcome: 'team_one', goalDifference: 3, teams: [['5', '11', '7', '10', '4'], ['1', '2', '6', '8', '9']], goals: { '5': 2, '11': 1 } },
  { id: 'demo-match-5', createdAt: '2026-11-13T21:00:00Z', outcome: 'team_two', goalDifference: 1, teams: [['3', '6', '8', '12', '9'], ['5', '11', '1', '10', '4']], goals: { '5': 1 } },
  { id: 'demo-match-6', createdAt: '2026-11-20T21:00:00Z', outcome: 'team_one', goalDifference: 2, teams: [['5', '11', '2', '12', '4'], ['1', '3', '7', '8', '9']], goals: { '2': 1, '5': 1 } },
  { id: 'demo-match-7', createdAt: '2026-11-27T21:00:00Z', outcome: 'team_two', goalDifference: 2, teams: [['1', '6', '7', '10', '9'], ['5', '11', '3', '8', '4']], goals: { '11': 2 } },
  { id: 'demo-match-8', createdAt: '2026-12-04T21:00:00Z', outcome: 'team_one', goalDifference: 1, teams: [['5', '2', '11', '12', '9'], ['1', '3', '6', '10', '4']], goals: { '5': 1 } },
]

export const demoMatchResult = (match: DemoMatch, playerId: string): 'win' | 'loss' | 'draw' | null => {
  const team = match.teams.findIndex((ids) => ids.includes(playerId))
  if (team < 0) return null
  return match.outcome === 'draw' ? 'draw' : (match.outcome === 'team_one') === (team === 0) ? 'win' : 'loss'
}
