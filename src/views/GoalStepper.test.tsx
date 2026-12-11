import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ResultEditor } from '../App'
import { GoalStepper, stepGoals } from './GoalStepper'

describe('stepGoals', () => {
  it('adds and subtracts one goal', () => {
    expect(stepGoals('2', 1)).toBe('3')
    expect(stepGoals('2', -1)).toBe('1')
  })
  it('treats an empty field as zero and never goes negative', () => {
    expect(stepGoals('', 1)).toBe('1')
    expect(stepGoals('', -1)).toBe('')
    expect(stepGoals('0', -1)).toBe('0')
  })
  it('recovers from garbage input', () => {
    expect(stepGoals('abc', 1)).toBe('1')
    expect(stepGoals('-3', 1)).toBe('1')
  })
  it('stops at the database limit', () => {
    expect(stepGoals('2147483647', 1)).toBe('2147483647')
  })
})

describe('goal stepper markup', () => {
  const html = renderToStaticMarkup(<GoalStepper name="Ana" value="2" onChange={() => undefined} />)
  it('has a numeric keyboard and labelled − and + buttons', () => {
    expect(html).toContain('inputMode="numeric"')
    expect(html).toContain('enterKeyHint="done"')
    expect(html).toContain('aria-label="Restar gol a Ana"')
    expect(html).toContain('aria-label="Sumar gol a Ana"')
    expect(html).toContain('aria-label="Goles de Ana"')
  })
  it('disables − at zero', () => {
    expect(renderToStaticMarkup(<GoalStepper name="Ana" value="0" onChange={() => undefined} />)).toMatch(/<button[^>]*aria-label="Restar gol a Ana"[^>]*disabled=""|<button[^>]*disabled=""[^>]*aria-label="Restar gol a Ana"/)
  })
})

describe('result sheet', () => {
  const noop = () => undefined
  const html = renderToStaticMarkup(<ResultEditor result="draw" goalDifference="" saving={false} participants={[{ id: 'ana', name: 'Ana', icon: '⚽', color: '#000' }, { kind: 'guest', id: 'guest:g', name: 'Luz', icon: '👤', color: '#ddd' }]}
    performanceRatings={new Map()} goalDrafts={new Map()} onClose={noop} onGoalDifferenceChange={noop} onPerformanceChange={noop} onPlayerGoalsChange={noop} onSave={noop} />)
  it('opens the numeric pad for the goal difference', () => {
    expect(html).toMatch(/id="goal-difference"[^>]*inputMode="numeric"/)
  })
  it('gives every player, guests included, a stepper, and exposes the grab handle', () => {
    expect(html).toContain('Restar gol a Ana')
    expect(html).toContain('Sumar gol a Luz')
    expect(html).toContain('sheet-grab')
  })
})
