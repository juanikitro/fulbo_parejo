import { describe, expect, it } from 'vitest'
import {
  answerComparison, assessmentOrder, assessmentProgress, ladderTargets, nextComparison, previewAssessment, startAssessment, undoComparison,
  type AssessmentState, type ComparisonAnswer,
} from './ratingAssessment'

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
