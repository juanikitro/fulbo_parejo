import { describe, expect, it } from 'vitest'
import {
  answerComparison, answerSegmented, assessmentOrder, assessmentProgress, assessmentSegments, ladderTargets, nextComparison, nextSegmentedComparison,
  previewAssessment, segmentedAnswerCount, segmentedOrder, segmentedProgress, segmentedTargets, startAssessment, startSegmentedAssessment,
  undoComparison, undoSegmented, type AssessmentState, type ComparisonAnswer, type SegmentedAssessment,
} from './ratingAssessment'
import type { Player } from './types'

// Drives the state machine with a hidden true ranking (lower index = better).
function run(ids: string[], truth: string[], ties: string[][] = []) {
  let state: AssessmentState = startAssessment(ids)
  let questions = 0
  const rank = (id: string) => truth.indexOf(id)
  const tied = (a: string, b: string) => ties.some((group) => group.includes(a) && group.includes(b))
  for (let next = nextComparison(state); next; next = nextComparison(state)) {
    const answer: ComparisonAnswer = tied(next.candidate, next.opponent) ? 'tie' : rank(next.candidate) < rank(next.opponent) ? 'candidate' : 'opponent'
    state = answerComparison(state, answer)
    questions += 1
  }
  return { state, questions }
}

describe('adaptive binary insertion', () => {
  it('asks one question per item when the input is already sorted', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    const { state, questions } = run(ids, ids)
    expect(questions).toBe(4)
    expect(assessmentOrder(state)).toEqual([['a'], ['b'], ['c'], ['d'], ['e']])
  })

  it('sorts any permutation with binary insertion', () => {
    const truth = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    for (const ids of [[...truth].reverse(), ['d', 'a', 'g', 'b', 'f', 'c', 'e'], ['b', 'a', 'd', 'c', 'f', 'e', 'g']]) {
      const { state, questions } = run(ids, truth)
      expect(assessmentOrder(state).flat()).toEqual(truth)
      expect(questions).toBeLessThanOrEqual(ids.length * Math.ceil(Math.log2(ids.length)))
    }
  })

  it('compares against the weakest first and then searches the rest', () => {
    let state = startAssessment(['a', 'b', 'c'])
    expect(nextComparison(state)).toEqual({ candidate: 'b', opponent: 'a' })
    state = answerComparison(state, 'opponent')
    expect(nextComparison(state)).toEqual({ candidate: 'c', opponent: 'b' })
    state = answerComparison(state, 'candidate')
    expect(nextComparison(state)).toEqual({ candidate: 'c', opponent: 'a' })
    state = answerComparison(state, 'candidate')
    expect(nextComparison(state)).toBeNull()
    expect(assessmentOrder(state)).toEqual([['c'], ['a'], ['b']])
  })

  it('groups ties right after the compared opponent', () => {
    const { state } = run(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd'], [['b', 'c']])
    expect(assessmentOrder(state)).toEqual([['a'], ['b', 'c'], ['d']])
  })

  it('undoes answers by rebuilding from the log', () => {
    let state = startAssessment(['a', 'b', 'c'])
    state = answerComparison(state, 'candidate')
    state = answerComparison(state, 'candidate')
    const undone = undoComparison(state)
    expect(undone.answers).toEqual(['candidate'])
    expect(nextComparison(undone)).toEqual(nextComparison(answerComparison(startAssessment(['a', 'b', 'c']), 'candidate')))
    expect(undoComparison(startAssessment(['a', 'b']))).toEqual(startAssessment(['a', 'b']))
    expect(nextComparison(undoComparison(undoComparison(state)))).toEqual({ candidate: 'b', opponent: 'a' })
  })

  it('does not mutate the previous state when answering', () => {
    const before = startAssessment(['a', 'b'])
    answerComparison(before, 'candidate')
    expect(before.answers).toEqual([])
    expect(nextComparison(before)).toEqual({ candidate: 'b', opponent: 'a' })
  })

  it('reports progress with a sensible estimate', () => {
    let state = startAssessment(['a', 'b', 'c', 'd'])
    expect(assessmentProgress(state).done).toBe(0)
    expect(assessmentProgress(state).estimatedTotal).toBeGreaterThanOrEqual(3)
    state = answerComparison(state, 'opponent')
    const progress = assessmentProgress(state)
    expect(progress.done).toBe(1)
    expect(progress.estimatedTotal).toBeGreaterThanOrEqual(2)
  })
})

describe('ladderTargets', () => {
  it('assigns the ladder values by rank and keeps the mean', () => {
    const current = new Map([['a', 40], ['b', 70], ['c', 55]])
    const targets = ladderTargets([['a'], ['b'], ['c']], current)
    expect(targets).toEqual(new Map([['a', 70], ['b', 55], ['c', 40]]))
  })

  it('gives tied players the mean of their slots', () => {
    const current = new Map([['a', 40], ['b', 70], ['c', 55]])
    const targets = ladderTargets([['b', 'a'], ['c']], current)
    expect(targets.get('b')).toBe(62.5)
    expect(targets.get('a')).toBe(62.5)
    expect(targets.get('c')).toBe(40)
  })

  it('keeps every target inside the rating scale the server accepts (0 to scale)', () => {
    // A learned rating can drift past the scale (e.g. 103.4 after a 10-to-100 conversion); the server rejects it.
    const current = new Map([['a', 103.4], ['b', 70], ['c', -1.2]])
    const targets = ladderTargets([['c'], ['b'], ['a']], current, 100)
    expect(targets).toEqual(new Map([['c', 100], ['b', 70], ['a', 0]]))
  })
})

describe('segmentedTargets with a scale', () => {
  it('clamps targets of every segment into the scale', () => {
    let state = startSegmentedAssessment([['a', 'b'], ['gk1', 'gk2']])
    state = answerSegmented(state, 'opponent')
    state = answerSegmented(state, 'opponent')
    const targets = segmentedTargets(state, new Map([['a', 104], ['b', 70], ['gk1', 101], ['gk2', 60]]), 100)
    expect(Math.max(...targets.values())).toBeLessThanOrEqual(100)
    expect(Math.min(...targets.values())).toBeGreaterThanOrEqual(0)
  })
})

describe('previewAssessment', () => {
  it('applies the scalar Kalman update', () => {
    const { mean, sd } = previewAssessment(50, 10, 60, 5)
    expect(mean).toBe(58)
    expect(sd).toBe(4.47)
  })

  it('moves uncertain players more than confident ones', () => {
    expect(previewAssessment(50, 10, 60, 5).mean - 50).toBeGreaterThan(previewAssessment(50, 3, 60, 5).mean - 50)
  })
})

describe('goalkeepers are assessed apart, at the end', () => {
  const field = (id: string) => ({ id, preferredPosition: 'MC' as const })
  const keeper = (id: string) => ({ id, preferredPosition: 'PO' as const })

  it('moves goalkeepers to a trailing segment and keeps secondary keepers with the field players', () => {
    const secondaryKeeper: Pick<Player, 'id' | 'preferredPosition' | 'secondaryPosition'> = { id: 'sec', preferredPosition: 'DFC', secondaryPosition: 'PO' }
    const segments = assessmentSegments([keeper('gk1'), field('a'), secondaryKeeper, keeper('gk2'), field('b')])
    expect(segments).toEqual([['a', 'sec', 'b'], ['gk1', 'gk2']])
  })

  it('only compares goalkeepers with goalkeepers, after every field comparison', () => {
    let state: SegmentedAssessment = startSegmentedAssessment([['a', 'b', 'c'], ['gk1', 'gk2', 'gk3']])
    const keepers = new Set(['gk1', 'gk2', 'gk3'])
    const seen: boolean[] = []
    for (let next = nextSegmentedComparison(state); next; next = nextSegmentedComparison(state)) {
      expect(keepers.has(next.candidate)).toBe(keepers.has(next.opponent))
      expect(next.segment).toBe(keepers.has(next.candidate) ? 1 : 0)
      seen.push(keepers.has(next.candidate))
      state = answerSegmented(state, 'candidate')
    }
    expect(seen.indexOf(true)).toBeGreaterThan(0)
    expect(seen.slice(seen.indexOf(true)).every(Boolean)).toBe(true)
    expect(segmentedOrder(state)).toEqual([[['c'], ['b'], ['a']], [['gk3'], ['gk2'], ['gk1']]])
  })

  it('maps goalkeepers onto their own rating ladder and leaves field targets alone', () => {
    let state = startSegmentedAssessment([['a', 'b'], ['gk1', 'gk2']])
    state = answerSegmented(state, 'opponent') // b below a: field order unchanged
    state = answerSegmented(state, 'candidate') // gk2 above gk1: keepers swap
    const ratings = new Map([['a', 80], ['b', 70], ['gk1', 60], ['gk2', 50]])
    expect(Object.fromEntries(segmentedTargets(state, ratings))).toEqual({ a: 80, b: 70, gk2: 60, gk1: 50 })
  })

  it('undo steps back into the field segment once the keeper segment has no answers', () => {
    let state = startSegmentedAssessment([['a', 'b'], ['gk1', 'gk2']])
    state = answerSegmented(state, 'candidate')
    expect(nextSegmentedComparison(state)?.segment).toBe(1)
    state = undoSegmented(state)
    expect(segmentedAnswerCount(state)).toBe(0)
    expect(nextSegmentedComparison(state)).toEqual({ candidate: 'b', opponent: 'a', segment: 0 })
  })

  it('asks nothing about a lone goalkeeper and keeps his rating', () => {
    let state = startSegmentedAssessment([['a', 'b'], ['gk1']])
    state = answerSegmented(state, 'opponent')
    expect(nextSegmentedComparison(state)).toBeNull()
    expect(segmentedTargets(state, new Map([['a', 80], ['b', 70], ['gk1', 55]])).get('gk1')).toBe(55)
    expect(segmentedProgress(state)).toEqual({ done: 1, estimatedTotal: 1 })
  })
})
