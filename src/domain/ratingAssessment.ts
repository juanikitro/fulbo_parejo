// Pairwise "who plays better?" assessment: adaptive binary-insertion sort driven by human answers.
import { isGoalkeeper, type Player } from './types'

export type ComparisonAnswer = 'candidate' | 'opponent' | 'tie'
export type Comparison = { candidate: string; opponent: string }

export type AssessmentState = {
  ids: readonly string[]
  answers: readonly ComparisonAnswer[]
  // Derived by replaying `answers`; kept on the state so reads are cheap.
  sorted: readonly string[]
  tiedWithPrevious: readonly boolean[]
  next: number
  low: number
  high: number
  phase: 'last' | 'search'
}

const initial = (ids: readonly string[], answers: readonly ComparisonAnswer[]): AssessmentState => {
  const base: AssessmentState = { ids, answers, sorted: ids.slice(0, 1), tiedWithPrevious: [false], next: 1, low: 0, high: 0, phase: 'last' }
  return ids.length === 0 ? { ...base, sorted: [], tiedWithPrevious: [], next: 0 } : base
}

export const startAssessment = (ids: readonly string[]): AssessmentState => initial([...ids], [])

export function nextComparison(state: AssessmentState): Comparison | null {
  if (state.next >= state.ids.length) return null
  const candidate = state.ids[state.next]
  const index = state.phase === 'last' ? state.sorted.length - 1 : Math.floor((state.low + state.high) / 2)
  return { candidate, opponent: state.sorted[index] }
}

const insert = (state: AssessmentState, position: number, tied: boolean): AssessmentState => {
  const candidate = state.ids[state.next]
  const sorted = [...state.sorted.slice(0, position), candidate, ...state.sorted.slice(position)]
  const flags = [...state.tiedWithPrevious.slice(0, position), tied, ...state.tiedWithPrevious.slice(position)]
  return { ...state, sorted, tiedWithPrevious: flags, next: state.next + 1, phase: 'last', low: 0, high: 0 }
}

function step(state: AssessmentState, answer: ComparisonAnswer): AssessmentState {
  const comparison = nextComparison(state)
  if (!comparison) return state
  const opponentIndex = state.sorted.indexOf(comparison.opponent)
  if (answer === 'tie') return insert(state, opponentIndex + 1, true)
  if (state.phase === 'last') {
    // Worse than (or equal to) the weakest: goes last. Better: search among the rest.
    if (answer === 'opponent') return insert(state, state.sorted.length, false)
    const high = state.sorted.length - 1
    return high === 0 ? insert(state, 0, false) : { ...state, phase: 'search', low: 0, high }
  }
  const mid = opponentIndex
  const low = answer === 'candidate' ? state.low : mid + 1
  const high = answer === 'candidate' ? mid : state.high
  return low >= high ? insert(state, low, false) : { ...state, low, high }
}

export function answerComparison(state: AssessmentState, answer: ComparisonAnswer): AssessmentState {
  if (!nextComparison(state)) return state
  const answers = [...state.answers, answer]
  return { ...step(state, answer), answers }
}

export function undoComparison(state: AssessmentState): AssessmentState {
  if (state.answers.length === 0) return state
  return state.answers.slice(0, -1).reduce(answerComparison, initial(state.ids, []))
}

// Questions are at most ceil(log2(n+1)) per item when the input is unsorted.
export function assessmentProgress(state: AssessmentState) {
  const n = state.ids.length
  const remaining = Array.from({ length: Math.max(0, n - state.next) }, (_, i) => Math.ceil(Math.log2(state.next + i + 1)) + 1)
  const pending = remaining.reduce((sum, value) => sum + value, 0)
  const done = state.answers.length
  return { done, estimatedTotal: done + (nextComparison(state) ? Math.max(1, Math.ceil(pending * 0.5)) : 0) }
}

export function assessmentOrder(state: AssessmentState): string[][] {
  const groups: string[][] = []
  state.sorted.forEach((id, index) => {
    if (index > 0 && state.tiedWithPrevious[index]) groups[groups.length - 1].push(id)
    else groups.push([id])
  })
  return groups
}

const round2 = (value: number) => Math.round(value * 100) / 100

// Maps the order onto the group's own rating ladder so the roster keeps its scale and mean.
// With a scale, every target is kept inside [0, scale]: the server rejects any assessed rating outside it,
// and a learned rating can drift past the scale.
export function ladderTargets(groups: readonly (readonly string[])[], currentRatings: ReadonlyMap<string, number>, scale?: number): Map<string, number> {
  const ids = groups.flat()
  const ladder = ids.map((id) => currentRatings.get(id) ?? 0).sort((a, b) => b - a)
  const targets = new Map<string, number>()
  let slot = 0
  for (const group of groups) {
    const values = ladder.slice(slot, slot + group.length)
    const mean = values.reduce((sum, value) => sum + value, 0) / group.length
    const target = scale === undefined ? mean : Math.min(scale, Math.max(0, mean))
    for (const id of group) targets.set(id, round2(target))
    slot += group.length
  }
  return targets
}

// ---------- Segments: goalkeepers are only ranked against each other, after the field players ----------

/** Field players first, then goalkeepers (by preferred position; secondary keepers stay with the field). */
export function assessmentSegments(players: readonly Pick<Player, 'id' | 'preferredPosition'>[]): string[][] {
  const field = players.filter(({ preferredPosition }) => !isGoalkeeper(preferredPosition)).map(({ id }) => id)
  const keepers = players.filter(({ preferredPosition }) => isGoalkeeper(preferredPosition)).map(({ id }) => id)
  return [field, keepers]
}

/** Independent assessments answered one after another; each segment has its own order and rating ladder. */
export type SegmentedAssessment = { segments: readonly AssessmentState[] }
export type SegmentedComparison = Comparison & { segment: number }

export const startSegmentedAssessment = (groups: readonly (readonly string[])[]): SegmentedAssessment =>
  ({ segments: groups.filter((group) => group.length > 0).map(startAssessment) })

const activeSegment = (state: SegmentedAssessment) => state.segments.findIndex((segment) => nextComparison(segment) !== null)

const replaceSegment = (state: SegmentedAssessment, index: number, segment: AssessmentState): SegmentedAssessment =>
  ({ segments: state.segments.map((current, position) => position === index ? segment : current) })

export function nextSegmentedComparison(state: SegmentedAssessment): SegmentedComparison | null {
  const index = activeSegment(state)
  const comparison = index < 0 ? null : nextComparison(state.segments[index])
  return comparison && { ...comparison, segment: index }
}

export function answerSegmented(state: SegmentedAssessment, answer: ComparisonAnswer): SegmentedAssessment {
  const index = activeSegment(state)
  return index < 0 ? state : replaceSegment(state, index, answerComparison(state.segments[index], answer))
}

// Segments are answered in order, so the last one with answers holds the most recent answer.
export function undoSegmented(state: SegmentedAssessment): SegmentedAssessment {
  let index = state.segments.length - 1
  while (index >= 0 && state.segments[index].answers.length === 0) index -= 1
  return index < 0 ? state : replaceSegment(state, index, undoComparison(state.segments[index]))
}

export const segmentedAnswerCount = (state: SegmentedAssessment) =>
  state.segments.reduce((sum, segment) => sum + segment.answers.length, 0)

export function segmentedProgress(state: SegmentedAssessment) {
  return state.segments.map(assessmentProgress).reduce((sum, progress) =>
    ({ done: sum.done + progress.done, estimatedTotal: sum.estimatedTotal + progress.estimatedTotal }), { done: 0, estimatedTotal: 0 })
}

export const segmentedOrder = (state: SegmentedAssessment): string[][][] => state.segments.map(assessmentOrder)

export function segmentedTargets(state: SegmentedAssessment, currentRatings: ReadonlyMap<string, number>, scale?: number): Map<string, number> {
  return new Map(segmentedOrder(state).flatMap((groups) => [...ladderTargets(groups, currentRatings, scale)]))
}

export function previewAssessment(mean: number, sd: number, target: number, noiseSd: number) {
  const gain = sd ** 2 / (sd ** 2 + noiseSd ** 2)
  return { mean: round2(mean + gain * (target - mean)), sd: round2(Math.sqrt((sd ** 2 * noiseSd ** 2) / (sd ** 2 + noiseSd ** 2))) }
}
