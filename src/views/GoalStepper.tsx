const MAX_GOALS = 2147483647

/** Next value of a goals field after pressing − or +. Empty counts as zero; the result is never negative. */
export function stepGoals(current: string, delta: 1 | -1): string {
  const parsed = Number.parseInt(current, 10)
  const base = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
  if (current.trim() === '' && delta < 0) return ''
  return String(Math.min(MAX_GOALS, Math.max(0, base + delta)))
}

/** Per-player goals: numeric keyboard plus 44 px − / + buttons so the keyboard is rarely needed. */
export function GoalStepper({ name, value, onChange }: { name: string; value: string; onChange: (value: string) => void }) {
  const atZero = value.trim() === '' || Number.parseInt(value, 10) <= 0
  return <div className="player-goals-field">
    <span>Goles <small>opcional</small></span>
    <div className="goal-stepper">
      <button type="button" className="goal-step" aria-label={`Restar gol a ${name}`} disabled={atZero} onClick={() => onChange(stepGoals(value, -1))}>−</button>
      <input type="number" inputMode="numeric" enterKeyHint="done" min="0" step="1" max={MAX_GOALS} aria-label={`Goles de ${name}`} value={value} onChange={(event) => onChange(event.target.value)} />
      <button type="button" className="goal-step" aria-label={`Sumar gol a ${name}`} onClick={() => onChange(stepGoals(value, 1))}>+</button>
    </div>
  </div>
}
