// npm run calibrate -- <export.json> [--grid coarse|fine] [--burn-in N]
// npm run calibrate -- --synthetic [--seed N] [--grid coarse|fine] [--burn-in N]
import { readFileSync } from 'node:fs'
import { evaluate } from './evaluate.ts'
import type { Metrics } from './evaluate.ts'
import { parseExport } from './exportFormat.ts'
import { GRIDS, fit } from './fit.ts'
import type { FitReport } from './fit.ts'
import { DEFAULT_CONSTANTS } from './model.ts'
import { generateRoster } from './synthetic.ts'

const out = (line = ''): void => {
  process.stdout.write(`${line}\n`)
}
const f = (value: number, digits = 3): string => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a')

interface Args {
  file: string | null
  synthetic: boolean
  seed: number
  grid: 'coarse' | 'fine'
  burnIn: number
}

function parseArgs(argv: string[]): Args {
  const args: Args = { file: null, synthetic: false, seed: 1, grid: 'coarse', burnIn: 0 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const value = (): string => {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '--synthetic') args.synthetic = true
    else if (a === '--seed') args.seed = Number(value())
    else if (a === '--burn-in') args.burnIn = Number(value())
    else if (a === '--grid') {
      const g = value()
      if (g !== 'coarse' && g !== 'fine') throw new Error(`--grid expects coarse or fine, got ${g}`)
      args.grid = g
    } else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`)
    else args.file = a
  }
  if (!args.synthetic && !args.file) {
    throw new Error('Usage: npm run calibrate -- <export.json> [--grid coarse|fine] [--burn-in N] | --synthetic [--seed N]')
  }
  if (!Number.isInteger(args.burnIn) || args.burnIn < 0) throw new Error('--burn-in expects a non-negative integer')
  if (!Number.isFinite(args.seed)) throw new Error('--seed expects a number')
  return args
}

function constantsLine(c: FitReport['best']['constants']): string {
  return `σ₀=${c.priorSd} goals/pt=${c.goalsPerPoint} noise=${c.marginNoise} drift=${c.drift}`
}

function metricsLine(m: Metrics): string {
  return `LL=${f(m.logLik)} Brier=${f(m.brier)} MAE=${f(m.mae)}`
}

function runFile(args: Args): void {
  const data = parseExport(JSON.parse(readFileSync(args.file as string, 'utf8')))
  const matches = data.timeline.filter((e) => e.kind === 'match').length
  out(`Export: ${data.players.length} players, ${matches} matches, ${data.timeline.length - matches} other events, scale ${data.scale}`)
  const report = fit(data, { grid: GRIDS[args.grid], burnIn: args.burnIn })
  out(`Grid: ${args.grid} (${report.evaluations} replays), burn-in ${args.burnIn}, scored matches ${report.defaults.metrics.scored}`)
  out(`Defaults: ${constantsLine(report.defaults.constants)}  ${metricsLine(report.defaults.metrics)}`)
  out(`Best:     ${constantsLine(report.best.constants)}  ${metricsLine(report.best.metrics)}`)
  out(`Delta mean log-likelihood (best - defaults): ${f(report.deltaLogLik, 4)}`)
  const w = report.defaultsWithinOneStep
  out(`Defaults within one grid step of the optimum: σ₀=${w.sigma0} goals/pt=${w.goalsPerPoint} noise=${w.marginNoise} drift=${w.drift}`)
  out(
    report.assessNoise.status === 'fitted'
      ? `Assessment noise: fitted ${report.assessNoise.value} (default ${DEFAULT_CONSTANTS.assessNoise}), ${metricsLine(report.assessNoise.metrics)}`
      : `Assessment noise: ${report.assessNoise.reason}`,
  )
  if (!Number.isNaN(report.defaults.metrics.signLogProb)) {
    out(`Unknown-margin wins: ${report.defaults.metrics.nSign}, mean sign log-prob (defaults) ${f(report.defaults.metrics.signLogProb)}`)
  }
}

interface Scenario {
  name: string
  k: number
  noise: number
  drift: number
}

const SCENARIOS: Scenario[] = [
  { name: 'defaults', k: 0.15, noise: 2.5, drift: 1 },
  { name: 'k=0.10', k: 0.1, noise: 2.5, drift: 1 },
  { name: 'k=0.25', k: 0.25, noise: 2.5, drift: 1 },
  { name: 'noise=2', k: 0.15, noise: 2, drift: 1 },
  { name: 'noise=3.5', k: 0.15, noise: 3.5, drift: 1 },
  { name: 'drift=0', k: 0.15, noise: 2.5, drift: 0 },
  { name: 'drift=2', k: 0.15, noise: 2.5, drift: 2 },
]

const ROSTERS_PER_SCENARIO = 3

function runSynthetic(args: Args): void {
  out(`Synthetic study: ${ROSTERS_PER_SCENARIO} rosters x 24 players x 150 matches per scenario, seed ${args.seed}, grid ${args.grid}, burn-in ${args.burnIn}`)
  out('True process uses seeds with error sd 10 and stated prior sd 10. Fits are pooled over the rosters.')
  out()
  const header = ['scenario', 'true k/noise/drift', 'fit σ₀', 'fit k', 'fit noise', 'fit drift', 'LL fit', 'LL def', 'Brier fit', 'Brier def', 'MAE fit', 'MAE def', 'RMSE fit', 'RMSE def']
  const rows: string[][] = [header]
  SCENARIOS.forEach((s, si) => {
    const rosters = Array.from({ length: ROSTERS_PER_SCENARIO }, (_, r) =>
      generateRoster({ seed: args.seed * 1000 + si * 10 + r, kTrue: s.k, noiseTrue: s.noise, driftTrue: s.drift }),
    )
    const report = fit(rosters.map((r) => r.data), { grid: GRIDS[args.grid], burnIn: args.burnIn })
    const rmse = (constants: FitReport['best']['constants']): number => {
      const sq = rosters.map((r) => {
        const stripped = { ...r.data, players: r.data.players.map((p) => ({ ...p, priorSd: null })) }
        return evaluate(stripped, constants, { burnIn: args.burnIn, trueSkills: r.trueSkills }).metrics.rmse as number
      })
      return Math.sqrt(sq.reduce((a, b) => a + b * b, 0) / sq.length)
    }
    const b = report.best
    const d = report.defaults
    rows.push([
      s.name,
      `${s.k}/${s.noise}/${s.drift}`,
      String(b.constants.priorSd),
      String(b.constants.goalsPerPoint),
      String(b.constants.marginNoise),
      String(b.constants.drift),
      f(b.metrics.logLik),
      f(d.metrics.logLik),
      f(b.metrics.brier, 4),
      f(d.metrics.brier, 4),
      f(b.metrics.mae),
      f(d.metrics.mae),
      f(rmse(b.constants), 2),
      f(rmse(d.constants), 2),
    ])
    if (s.name === 'defaults') {
      const w = report.defaultsWithinOneStep
      out(`(true process = defaults) defaults within one grid step of the optimum: σ₀=${w.sigma0} k=${w.goalsPerPoint} noise=${w.marginNoise} drift=${w.drift}`)
    }
  })
  const widths = header.map((_, c) => Math.max(...rows.map((r) => r[c].length)))
  for (const row of rows) out(row.map((cell, c) => cell.padEnd(widths[c])).join('  '))
  out()
  out('Assessment noise: not fittable from this data (synthetic rosters here have no assessments).')
}

try {
  const args = parseArgs(process.argv.slice(2))
  if (args.synthetic) runSynthetic(args)
  else runFile(args)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
