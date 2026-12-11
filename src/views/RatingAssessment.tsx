import { useEffect, useMemo, useRef, useState } from 'react'
import { RATING_SCALE } from '../domain/elo'
import { useSheet } from '../lib/sheetGestures'
import { assessmentSd, defaultPriorSd } from '../domain/initialRating'
import {
  answerSegmented, assessmentSegments, nextSegmentedComparison, previewAssessment, segmentedAnswerCount, segmentedOrder, segmentedProgress,
  segmentedTargets, startSegmentedAssessment, undoSegmented, type ComparisonAnswer, type SegmentedAssessment,
} from '../domain/ratingAssessment'
import { positionLabel } from '../data/catalog'
import { isGoalkeeper, type Player } from '../domain/types'

type RatingAssessmentProps = {
  players: Player[]
  onClose: () => void
  onApply: (ratings: ReadonlyMap<string, number>) => Promise<void>
}

type Step = 'select' | 'compare' | 'review'
const MIN_PLAYERS = 3
const fmt = (value: number) => value.toFixed(2)
const signed = (value: number) => `${value > 0 ? '+' : ''}${fmt(value)}`

function ComparisonCard({ player, shortcut, onPick }: { player: Player; shortcut: string; onPick: () => void }) {
  return <button type="button" className="assessment-card" onClick={onPick}>
    <span className="player-icon" style={{ backgroundColor: player.color }} aria-hidden="true">{player.icon}</span>
    <strong>{player.name}</strong>
    <small>{player.preferredPosition ? `${player.preferredPosition} · ${positionLabel[player.preferredPosition]}` : 'Sin posición'}</small>
    <span className="assessment-card-action">Juega mejor <kbd aria-hidden="true">{shortcut}</kbd></span>
  </button>
}

export default function RatingAssessment({ players, onClose, onApply }: RatingAssessmentProps) {
  // Goalkeepers go last: they are ranked only against each other, after the field players.
  const ranked = useMemo(() => [...players].sort((a, b) => Number(isGoalkeeper(a.preferredPosition)) - Number(isGoalkeeper(b.preferredPosition))
    || b.learnedRating - a.learnedRating || a.name.localeCompare(b.name, 'es-AR')), [players])
  const hasKeepers = ranked.some(({ preferredPosition }) => isGoalkeeper(preferredPosition))
  const scale = RATING_SCALE
  const [step, setStep] = useState<Step>('select')
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(ranked.map(({ id }) => id)))
  const [state, setState] = useState<SegmentedAssessment | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLElement>(null)
  useSheet(onClose, dialog)
  const byId = useMemo(() => new Map(ranked.map((player) => [player.id, player])), [ranked])

  useEffect(() => {
    const opener = document.activeElement
    closeButton.current?.focus()
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }
  }, [])

  // A step change unmounts the focused button; keep focus (and the arrow shortcuts) inside the dialog.
  useEffect(() => {
    if (dialog.current && !dialog.current.contains(document.activeElement)) dialog.current.focus()
  }, [step, state])

  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const start = () => {
    setState(startSegmentedAssessment(assessmentSegments(ranked.filter(({ id }) => selected.has(id)))))
    setError(null)
    setStep('compare')
  }
  const answer = (value: ComparisonAnswer) => {
    if (!state) return
    const next = answerSegmented(state, value)
    setState(next)
    if (!nextSegmentedComparison(next)) setStep('review')
  }
  const undo = () => {
    if (!state) return
    if (segmentedAnswerCount(state) === 0) { setStep('select'); return }
    setState(undoSegmented(state))
    setStep('compare')
  }

  const comparison = state && step === 'compare' ? nextSegmentedComparison(state) : null
  const candidate = comparison && byId.get(comparison.candidate)
  const opponent = comparison && byId.get(comparison.opponent)
  const comparingKeepers = Boolean(candidate && isGoalkeeper(candidate.preferredPosition))
  const progress = state ? segmentedProgress(state) : null

  const proposals = useMemo(() => {
    if (!state || step !== 'review') return null
    const targets = segmentedTargets(state, new Map(ranked.map((player) => [player.id, player.learnedRating])), scale)
    const sections = segmentedOrder(state).map((groups) => {
      const rows = groups.flatMap((group, rank) => group.map((id) => {
        const player = byId.get(id)!
        const preview = previewAssessment(player.learnedRating, player.ratingSd ?? player.priorSd ?? defaultPriorSd(scale), targets.get(id)!, assessmentSd(scale))
        return { player, rank: rank + 1, tied: group.length > 1, preview, delta: Math.round((preview.mean - player.learnedRating) * 100) / 100 }
      }))
      return { keepers: isGoalkeeper(rows[0]?.player.preferredPosition), rows }
    })
    return { sections, targets }
  }, [state, step, ranked, byId, scale])

  const apply = async () => {
    if (!proposals || saving) return
    setSaving(true); setError(null)
    try { await onApply(proposals.targets) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'No se pudo aplicar el reajuste.'); setSaving(false) }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(); return }
    if (step === 'compare' && comparison && !(event.target instanceof HTMLInputElement)) {
      const shortcut: Record<string, ComparisonAnswer> = { ArrowLeft: 'candidate', ArrowRight: 'opponent', ArrowDown: 'tie' }
      const value = shortcut[event.key]
      if (value) { event.preventDefault(); answer(value); return }
    }
    if (event.key !== 'Tab') return
    const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]')
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (first && last && ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last))) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
    }
  }

  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section ref={dialog} tabIndex={-1} className="result-modal assessment-modal" role="dialog" aria-modal="true" aria-labelledby="assessment-title" onMouseDown={(event) => event.stopPropagation()} onKeyDown={onKeyDown}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading">
        <div><p className="eyebrow">REAJUSTAR MEDIAS · PASO {step === 'select' ? 1 : step === 'compare' ? 2 : 3} DE 3</p><h2 id="assessment-title">{step === 'select' ? 'Elegí a quiénes ordenar' : step === 'compare' ? '¿Quién juega mejor?' : 'Revisá el nuevo orden'}</h2></div>
        <button ref={closeButton} type="button" aria-label="Cerrar" onClick={onClose}>×</button>
      </div>

      {step === 'select' && <>
        <p className="muted">Vas a comparar jugadores de a dos y la app arma el orden con pocas preguntas. Ese orden se suma como evidencia a las medias actuales: no las pisa.</p>
        <fieldset className="assessment-list">
          <legend>Jugadores ({selected.size} de {ranked.length})</legend>
          {ranked.map((player) => <label key={player.id} className="assessment-option">
            <input type="checkbox" checked={selected.has(player.id)} onChange={() => toggle(player.id)} />
            <span className="player-icon" style={{ backgroundColor: player.color }} aria-hidden="true">{player.icon}</span>
            <strong>{player.name}</strong>
          </label>)}
        </fieldset>
        {hasKeepers && <p className="muted assessment-note">🧤 Los arqueros se comparan solo entre ellos, al final.</p>}
        {selected.size < MIN_PLAYERS && <p className="muted" role="status">Elegí al menos {MIN_PLAYERS} jugadores.</p>}
        <div className="modal-actions"><button type="button" className="cancel-button" onClick={onClose}>Cancelar</button><button type="button" className="save-player" disabled={selected.size < MIN_PLAYERS} onClick={start}>Empezar a comparar</button></div>
      </>}

      {step === 'compare' && candidate && opponent && progress && <>
        <div className="assessment-progress">
          <div role="progressbar" aria-label="Avance de las comparaciones" aria-valuemin={0} aria-valuemax={progress.estimatedTotal} aria-valuenow={progress.done}><i style={{ width: `${Math.min(100, (progress.done / progress.estimatedTotal) * 100)}%` }} /></div>
          <small aria-live="polite">Comparación {progress.done + 1} de ~{progress.estimatedTotal}</small>
        </div>
        {comparingKeepers && <p className="assessment-segment-label">🧤 Arqueros · solo entre ellos</p>}
        <div className="assessment-versus" role="group" aria-label="Elegí quién juega mejor">
          <ComparisonCard player={candidate} shortcut="←" onPick={() => answer('candidate')} />
          <button type="button" className="assessment-tie" onClick={() => answer('tie')}>Parejos <kbd aria-hidden="true">↓</kbd></button>
          <ComparisonCard player={opponent} shortcut="→" onPick={() => answer('opponent')} />
        </div>
        <p className="muted assessment-hint">Las medias se ocultan a propósito para que decidas sin sesgo. Atajos: ← izquierda, → derecha, ↓ parejos.</p>
        <div className="modal-actions"><button type="button" className="cancel-button" onClick={undo}>{segmentedAnswerCount(state!) === 0 ? '← Volver' : 'Deshacer'}</button></div>
      </>}

      {step === 'review' && proposals && <>
        <p className="muted">Así quedaría cada media. El reajuste pesa más en quienes todavía tienen mucha incertidumbre.</p>
        {proposals.sections.map(({ keepers, rows }) => <section key={keepers ? 'keepers' : 'field'} className="assessment-review-section">
          {proposals.sections.length > 1 && <h3 className="assessment-segment-label">{keepers ? '🧤 Arqueros' : 'Jugadores de campo'}</h3>}
          <ol className="assessment-review">
            {rows.map(({ player, rank, tied, preview, delta }) => <li key={player.id}>
              <b>{rank}º{tied ? ' =' : ''}</b>
              <span className="player-icon" style={{ backgroundColor: player.color }} aria-hidden="true">{player.icon}</span>
              <strong>{player.name}</strong>
              <span className="assessment-change">{fmt(player.learnedRating)} → {fmt(preview.mean)}</span>
              <small className={`rating-offset ${delta > 0 ? 'positive-offset' : delta < 0 ? 'negative-offset' : ''}`}>{signed(delta)}</small>
            </li>)}
          </ol>
        </section>)}
        {error && <p className="detail-error" role="alert">{error}</p>}
        <div className="modal-actions"><button type="button" className="cancel-button" disabled={saving} onClick={undo}>Volver</button><button type="button" className="save-player" disabled={saving} onClick={() => void apply()}>{saving ? 'Aplicando…' : 'Aplicar reajuste ✓'}</button></div>
      </>}
    </section>
  </div>
}
