// Seeded synthetic rosters with known true skills, emitted in the export format.
import type { ExportData, MatchEvent, TeamMember, TimelineEvent } from './exportFormat.ts'

/** mulberry32: small deterministic PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface Rng {
  uniform(): number
  normal(mean?: number, sd?: number): number
  int(maxExclusive: number): number
}

export function createRng(seed: number): Rng {
  const next = mulberry32(seed)
  return {
    uniform: next,
    normal(mean = 0, sd = 1) {
      const u = 1 - next()
      const v = next()
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    },
    int: (maxExclusive) => Math.floor(next() * maxExclusive),
  }
}

export interface SyntheticOptions {
  seed: number
  players: number
  matches: number
  /** Standard deviation of the true skills around 50. */
  skillSd: number
  /**
   * "prior" (default): seeds ~ N(50, skillSd) and the true skill = seed + N(0, seedErr), i.e. the
   * model's own generative story. "noisy-truth": skill ~ N(50, skillSd) and seed = skill + N(0, seedErr).
   */
  seedModel: 'prior' | 'noisy-truth'
  /** Error between a seed and the true skill. */
  seedErr: number
  /** Prior sd written to the export; undefined means seedErr, null means "use the default". */
  statedPriorSd?: number | null
  /** True goals per rating point. */
  kTrue: number
  /** True margin noise, in goals. */
  noiseTrue: number
  /** True per-match drift standard deviation. */
  driftTrue: number
  /** Share of decided matches exported without goal difference. */
  nullMarginRate: number
  teamSizes: number[]
  /** Noise on the skills used to balance teams; larger means more lopsided teams. Balancing teams on the true skill biases the fitted goals per point downwards, so the default is loose. */
  balanceNoise: number
  withPerformance: boolean
  /** Share of matches where one team replaces a named player with a temporary guest. */
  guestRate: number
  /** Number of assessments sprinkled through the timeline. */
  assessments: number
  assessNoiseTrue: number
}

export const SYNTHETIC_DEFAULTS: SyntheticOptions = {
  seed: 1,
  players: 24,
  matches: 150,
  skillSd: 10,
  seedModel: 'prior',
  seedErr: 10,
  kTrue: 0.15,
  noiseTrue: 2.5,
  driftTrue: 1,
  nullMarginRate: 0.1,
  teamSizes: [5, 7],
  balanceNoise: 25,
  withPerformance: false,
  guestRate: 0,
  assessments: 0,
  assessNoiseTrue: 5,
}

export interface SyntheticRoster {
  data: ExportData
  /** True skills at the end of the timeline. */
  trueSkills: Record<string, number>
  initialSkills: Record<string, number>
}

function playerId(i: number): string {
  return `${(i + 1).toString(16).padStart(8, '0')}-0000-4000-8000-${(i + 1).toString(16).padStart(12, '0')}`
}

export function generateRoster(overrides: Partial<SyntheticOptions> = {}): SyntheticRoster {
  const o: SyntheticOptions = { ...SYNTHETIC_DEFAULTS, ...overrides }
  const rng = createRng(o.seed)
  const ids = Array.from({ length: o.players }, (_, i) => playerId(i))
  const draw = ids.map(() => rng.normal(50, o.skillSd))
  const noise = ids.map(() => rng.normal(0, o.seedErr))
  const theta = draw.map((d, i) => (o.seedModel === 'prior' ? d + noise[i] : d))
  const initialSkills = Object.fromEntries(ids.map((id, i) => [id, theta[i]]))
  const seeds = draw.map((d, i) => Math.round((o.seedModel === 'prior' ? d : d + noise[i]) * 100) / 100)
  const stated = o.statedPriorSd === undefined ? o.seedErr : o.statedPriorSd
  const players = ids.map((id, i) => ({
    id,
    seed: seeds[i],
    priorSd: stated !== null && stated > 0 ? stated : null,
    base: Math.round(seeds[i]),
  }))

  const sizes = o.teamSizes.filter((t) => t * 2 <= o.players)
  if (sizes.length === 0) throw new Error('No team size fits the roster')
  const assessAfter = new Set<number>()
  for (let a = 0; a < o.assessments; a++) assessAfter.add(rng.int(o.matches))

  const timeline: TimelineEvent[] = []
  let order = 0
  for (let m = 0; m < o.matches; m++) {
    const size = sizes[rng.int(sizes.length)]
    const pool = ids.map((_, i) => i)
    for (let k = 0; k < 2 * size; k++) {
      const j = k + rng.int(pool.length - k)
      ;[pool[k], pool[j]] = [pool[j], pool[k]]
    }
    const chosen = pool.slice(0, 2 * size)
    // Balanced split: snake draft over noisy skills.
    const ranked = chosen
      .map((i) => ({ i, key: theta[i] + rng.normal(0, o.balanceNoise) }))
      .sort((a, b) => b.key - a.key)
      .map((x) => x.i)
    const flip = rng.uniform() < 0.5
    const one: number[] = []
    const two: number[] = []
    ranked.forEach((i, pos) => {
      const inFirst = pos % 4 === 0 || pos % 4 === 3
      ;(inFirst !== flip ? one : two).push(i)
    })

    // A guest is an unknown player seen once: he takes a named player's place.
    const guestTheta: [number[], number[]] = [[], []]
    if (o.guestRate > 0 && rng.uniform() < o.guestRate) {
      const side = rng.uniform() < 0.5 ? 0 : 1
      const team = side === 0 ? one : two
      if (team.length > 1) {
        team.pop()
        guestTheta[side].push(rng.normal(50, Math.hypot(o.skillSd, o.seedErr)))
      }
    }
    // Form drift happens before the match, like the model.
    for (const i of [...one, ...two]) theta[i] += rng.normal(0, o.driftTrue)
    const mean = (team: number[]): number => {
      const g = guestTheta[team === one ? 0 : 1]
      return (team.reduce((s, i) => s + theta[i], g.reduce((a, b) => a + b, 0))) / (team.length + g.length)
    }
    const margin = Math.round(o.kTrue * (mean(one) - mean(two)) + rng.normal(0, o.noiseTrue))
    const outcome = margin > 0 ? 'team_one' : margin < 0 ? 'team_two' : 'draw'
    const hidden = outcome !== 'draw' && rng.uniform() < o.nullMarginRate
    const vote = (team: number[], i: number): TeamMember => {
      if (!o.withPerformance) return { id: ids[i], performance: 0 }
      const raw = (theta[i] - mean(team)) / 10 + rng.normal(0, 1)
      return { id: ids[i], performance: Math.max(-2, Math.min(2, Math.round(raw))) }
    }
    const match: MatchEvent = {
      kind: 'match',
      order: ++order,
      teamOne: one.map((i) => vote(one, i)),
      teamTwo: two.map((i) => vote(two, i)),
      outcome,
      goalDifference: hidden ? null : Math.abs(margin),
      guestsTeamOne: guestTheta[0].length,
      guestsTeamTwo: guestTheta[1].length,
    }
    timeline.push(match)
    if (assessAfter.has(m)) {
      const i = rng.int(o.players)
      timeline.push({
        kind: 'assessment',
        order: ++order,
        playerId: ids[i],
        rating: Math.round((theta[i] + rng.normal(0, o.assessNoiseTrue)) * 100) / 100,
      })
    }
  }
  const trueSkills = Object.fromEntries(ids.map((id, i) => [id, theta[i]]))
  return { data: { scale: 100, players, timeline }, trueSkills, initialSkills }
}
