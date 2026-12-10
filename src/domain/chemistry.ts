export type ChemistryOutcome = 'team_one' | 'team_two' | 'draw'

export type ChemistryMatch = {
  outcome: ChemistryOutcome
  teams: readonly [readonly string[], readonly string[]]
}

export type PairChemistry = ReadonlyMap<string, number>

export const CHEMISTRY_CONFIDENCE_MATCHES = 4

export type ChemistryPair = {
  playerIds: readonly [string, string]
  score: number
  matches: number
}

const keyForPair = (first: string, second: string) => first < second ? `${first}\u0000${second}` : `${second}\u0000${first}`

const outcomeValue = (outcome: ChemistryOutcome, team: 1 | 2) => outcome === 'draw' ? 0.25 : (outcome === 'team_one') === (team === 1) ? 1 : -1

export const pairChemistry = (chemistry: PairChemistry, first: string, second: string) => chemistry.get(keyForPair(first, second)) ?? 0

export function chemistryPairsFromHistory(matches: readonly ChemistryMatch[]): ChemistryPair[] {
  const totals = new Map<string, { playerIds: readonly [string, string]; points: number; matches: number }>()

  for (const match of matches) {
    match.teams.forEach((team, index) => {
      const value = outcomeValue(match.outcome, index === 0 ? 1 : 2)
      for (let first = 0; first < team.length; first += 1) {
        for (let second = first + 1; second < team.length; second += 1) {
          const a = team[first]
          const b = team[second]
          const key = keyForPair(a, b)
          const current = totals.get(key) ?? { playerIds: a < b ? [a, b] as const : [b, a] as const, points: 0, matches: 0 }
          current.points += value
          current.matches += 1
          totals.set(key, current)
        }
      }
    })
  }

  return [...totals.values()].map(({ playerIds, points, matches }) => ({
    playerIds,
    matches,
    score: points / matches * Math.min(1, matches / CHEMISTRY_CONFIDENCE_MATCHES),
  }))
}

export function chemistryScores(pairs: readonly ChemistryPair[], { sufficientEvidenceOnly = false } = {}): PairChemistry {
  const scores = new Map<string, number>()
  for (const pair of pairs) {
    if (!sufficientEvidenceOnly || pair.matches >= CHEMISTRY_CONFIDENCE_MATCHES) scores.set(keyForPair(...pair.playerIds), pair.score)
  }
  return scores
}

export function chemistryFromHistory(matches: readonly ChemistryMatch[]): PairChemistry {
  return chemistryScores(chemistryPairsFromHistory(matches))
}

export function chemistryExtremes<T extends ChemistryPair>(pairs: readonly T[], limit = 3) {
  const strongest = [...pairs].sort((a, b) => b.score - a.score).slice(0, limit)
  const included = new Set(strongest)
  const weakest = pairs.filter((pair) => !included.has(pair)).sort((a, b) => a.score - b.score).slice(0, limit)
  return { strongest, weakest }
}
