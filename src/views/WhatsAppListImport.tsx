import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { buildApplyPlan, buildReview, summarizeReview, type ApplyPlan, type ListDecision, type MatchReason, type ReviewProblemKind, type ReviewRow } from '../domain/callupListReview'
import { priorFromNumber, priorHint, type PriorConfidence } from '../domain/initialRating'
import { listNameMaxLength, parseWhatsAppList } from '../domain/whatsappList'
import { positions, type Player, type Position } from '../domain/types'
import { positionLabel } from '../data/catalog'
import type { CreateOutcome } from '../lib/callupListCreate'
import { useSheet } from '../lib/sheetGestures'

export type ListApplyOptions = { rating: number; confidence: PriorConfidence; replace: boolean }

type Props = {
  players: readonly Player[]
  scale: number
  rosterMean: number
  hasSelection: boolean
  onApply: (plan: ApplyPlan, options: ListApplyOptions) => Promise<CreateOutcome>
  onClose: () => void
  /** Test seam: start on the review step with this text already pasted. */
  initialText?: string
}

const reasonLabel: Record<MatchReason, string> = {
  'same-name': 'mismo nombre', initial: 'coincide la inicial', 'first-name': 'mismo nombre de pila',
  nickname: 'apodo conocido', prefix: 'nombre parecido', typo: 'escritura parecida',
}
const problemLabel: Record<ReviewProblemKind, string> = {
  pending: 'Elegí quién es, o si es otra persona.', // shown through the row badge and border
  'player-twice': 'Ese jugador ya está elegido en otra línea.',
  'name-empty': `Escribí un nombre de hasta ${listNameMaxLength} letras.`,
  'name-exists': 'Ya hay un jugador con ese nombre: elegilo en lugar de crear otro.',
  'name-repeated': 'Ese nombre nuevo está repetido en la lista.',
  'rating-invalid': 'La media tiene que estar dentro de la escala del plantel.',
}
const confidenceLevels: { value: PriorConfidence; label: string }[] = [{ value: 'low', label: 'Poco seguro' }, { value: 'medium', label: 'Bastante' }, { value: 'high', label: 'Muy seguro' }]
const sampleList = '⚽ Lista jueves 21hs\n1. Juan\n2. Nico ✅\n3. Pedro (arquero)\n4.\n\nSuplentes\n1. Fede'
const decimal = (value: number) => value.toLocaleString('es-AR', { maximumFractionDigits: 2 })
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

function rowBadge({ entry, match, decision }: ReviewRow) {
  if (entry.duplicateOf) return 'Repetido'
  if (entry.section === 'reserve') return 'Suplente'
  if (entry.section === 'out') return 'Baja'
  if (entry.plusOneOf) return `+1 de ${entry.plusOneOf}`
  if (match.kind === 'exact') return null
  if (match.kind === 'similar') return decision.kind === 'pending' ? '¿Quién es?' : decision.kind === 'player' ? 'Confirmado' : null
  return 'No está en el plantel'
}

export default function WhatsAppListImport({ players, scale, rosterMean, hasSelection, onApply, onClose, initialText }: Props) {
  const [text, setText] = useState(initialText ?? '')
  const [rows, setRows] = useState<ReviewRow[] | null>(() => initialText === undefined ? null : buildReview(parseWhatsAppList(initialText), players))
  const [skipped, setSkipped] = useState(() => initialText === undefined ? 0 : parseWhatsAppList(initialText).skipped.length)
  const [rating, setRating] = useState(() => String(Math.round(rosterMean * 100) / 100))
  const [confidence, setConfidence] = useState<PriorConfidence>('low')
  const [replace, setReplace] = useState(true)
  const [applying, setApplying] = useState(false)
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const dialog = useRef<HTMLElement>(null)
  // Back gesture and swipe-down close the sheet like every other sheet, except while the list is being applied.
  useSheet<HTMLElement>(() => { if (applying) return false; onClose() }, dialog)
  const titleId = useId()
  const byId = new Map(players.map((player) => [player.id, player]))

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => { if (opener?.isConnected) opener.focus() }
  }, [])
  useEffect(() => { dialog.current?.querySelector<HTMLElement>('textarea, .list-import-row button')?.focus() }, [rows === null])

  const read = () => {
    const parsed = parseWhatsAppList(text)
    setRows(buildReview(parsed, players)); setSkipped(parsed.skipped.length); setFailures(new Map()); setError(null)
  }
  const decide = (key: string, decision: ListDecision) => setRows((current) => current?.map((row) => row.entry.key === key ? { ...row, decision } : row) ?? null)

  const sharedRating = Number(rating.replace(',', '.'))
  const sharedValid = rating.trim() !== '' && Number.isFinite(sharedRating) && sharedRating >= 0 && sharedRating <= scale
  const summary = rows ? summarizeReview(rows, players, scale) : null
  const problems = new Map(summary?.problems.map(({ key, kind }) => [key, kind]))
  const callupSize = summary ? summary.matched + summary.create + summary.guests : 0
  const ready = Boolean(summary?.ready) && (summary!.create === 0 || sharedValid)

  const apply = async () => {
    if (!rows || !ready || applying) return
    setApplying(true); setError(null)
    try {
      const outcome = await onApply(buildApplyPlan(rows), { rating: sharedRating, confidence, replace })
      if (!outcome.failed.size) return
      // Players already created become regular matches, so a retry only creates the missing ones.
      setRows((current) => current?.map((row) => {
        const created = outcome.created.get(row.entry.key)
        return created ? { ...row, match: { kind: 'exact', playerId: created.id }, decision: { kind: 'player', playerId: created.id } } : row
      }) ?? null)
      setFailures(outcome.failed)
      setError(`No se pudieron crear ${plural(outcome.failed.size, 'jugador', 'jugadores')}. Revisá y volvé a aplicar.`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo aplicar la lista.')
    } finally { setApplying(false) }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') { event.stopPropagation(); if (!applying) onClose(); return }
    if (event.key !== 'Tab') return
    const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea, select')
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (first && last && ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last))) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
    }
  }

  const optionButton = (key: string, label: React.ReactNode, pressed: boolean, decision: ListDecision, extra?: string) =>
    <button type="button" className={`list-import-option${extra ? ` ${extra}` : ''}${pressed ? ' selected' : ''}`} aria-pressed={pressed} disabled={applying} onClick={() => decide(key, decision)}>{label}</button>

  const renderRow = (row: ReviewRow) => {
    const { entry, match, decision } = row
    const key = entry.key
    const badge = rowBadge(row)
    const problem = problems.get(key)
    const failure = failures.get(key)
    const playerIds = match.kind === 'exact' ? [match.playerId] : match.kind === 'similar' ? match.candidates.map(({ playerId }) => playerId) : []
    const reasons = new Map(match.kind === 'similar' ? match.candidates.map(({ playerId, reason }) => [playerId, reason]) : [])
    return <li key={key} className={`list-import-row decision-${decision.kind}${problem || failure ? ' has-problem' : ''}`}>
      <div className="list-import-source">
        <b aria-hidden="true">{entry.line}</b>
        <strong>{entry.name}</strong>
        {entry.note && <small>{entry.note}</small>}
        {badge && <span className="list-import-badge">{badge}</span>}
      </div>
      <div className="list-import-options" role="group" aria-label={`Qué hacer con ${entry.name}`}>
        {playerIds.map((id) => {
          const player = byId.get(id)
          if (!player) return null
          const reason = reasons.get(id)
          return <Fragment key={id}>{optionButton(key, <><span aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</span>{player.name}{reason && <small>{reasonLabel[reason]}</small>}</>,
            decision.kind === 'player' && decision.playerId === id, { kind: 'player', playerId: id }, 'list-import-player')}</Fragment>
        })}
        {optionButton(key, playerIds.length ? 'Es otro: crear' : 'Crear jugador', decision.kind === 'create', { kind: 'create', name: entry.plusOneOf ? '' : entry.name, rating: '', position: '' })}
        {optionButton(key, 'Invitado', decision.kind === 'guest', { kind: 'guest', name: entry.name })}
        {optionButton(key, 'Ignorar', decision.kind === 'ignore', { kind: 'ignore' })}
      </div>
      {decision.kind === 'create' && <div className="list-import-create">
        <label>Nombre<input value={decision.name} maxLength={listNameMaxLength} disabled={applying} onChange={(event) => decide(key, { ...decision, name: event.target.value })} /></label>
        <label>Media<input type="number" inputMode="decimal" min="0" max={scale} step="any" placeholder={rating} disabled={applying} value={decision.rating} onChange={(event) => decide(key, { ...decision, rating: event.target.value })} /></label>
        <label>Posición<select value={decision.position} disabled={applying} onChange={(event) => decide(key, { ...decision, position: event.target.value as Position | '' })}>
          <option value="">Sin posición</option>
          {positions.map((position) => <option key={position} value={position}>{position} · {positionLabel[position]}</option>)}
        </select></label>
      </div>}
      {decision.kind === 'guest' && <div className="list-import-create list-import-guest">
        <label>Nombre del invitado<input value={decision.name} maxLength={listNameMaxLength} disabled={applying} onChange={(event) => decide(key, { kind: 'guest', name: event.target.value })} /></label>
      </div>}
      {(failure || (problem && problem !== 'pending')) && <p className="list-import-problem" role="alert">{failure ?? problemLabel[problem!]}</p>}
    </li>
  }

  return <div className="modal-backdrop" onMouseDown={() => { if (!applying) onClose() }}>
    <section ref={dialog} className="result-modal list-import-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} onMouseDown={(event) => event.stopPropagation()} onKeyDown={onKeyDown}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading">
        <div><p className="eyebrow">CONVOCATORIA DESDE WHATSAPP · PASO {rows ? 2 : 1} DE 2</p><h2 id={titleId}>{rows ? 'Revisá la lista' : 'Pegá la lista del grupo'}</h2></div>
        <button type="button" aria-label="Cerrar" disabled={applying} onClick={onClose}>×</button>
      </div>

      {!rows && <>
        <p className="muted">Copiá el mensaje con la lista y pegalo acá. Se ignoran los números, emojis, encabezados y lugares vacíos; nada se guarda hasta que confirmes.</p>
        <label className="list-import-paste">Lista del grupo
          <textarea rows={9} value={text} placeholder={sampleList} onChange={(event) => setText(event.target.value)} />
        </label>
        <div className="modal-actions"><button type="button" className="cancel-button" onClick={onClose}>Cancelar</button><button type="button" className="save-player" disabled={!text.trim()} onClick={read}>Leer lista →</button></div>
      </>}

      {rows && summary && <>
        <ul className="list-import-summary" role="status" aria-live="polite" aria-label="Resumen de la lista">
          <li className="summary-matched"><b>{summary.matched}</b> en el plantel</li>
          <li className={summary.toConfirm ? 'summary-confirm attention' : 'summary-confirm'}><b>{summary.toConfirm}</b> a confirmar</li>
          <li className="summary-create"><b>{summary.create}</b> {summary.create === 1 ? 'nuevo' : 'nuevos'}</li>
          <li className="summary-guests"><b>{summary.guests}</b> {summary.guests === 1 ? 'invitado' : 'invitados'}</li>
          <li className="summary-ignored"><b>{summary.ignored}</b> {summary.ignored === 1 ? 'ignorado' : 'ignorados'}</li>
        </ul>
        {rows.length === 0 ? <p className="muted">No encontramos nombres en ese texto. Volvé y pegá la lista tal como está en el grupo.</p>
          : <ol className="list-import-rows">{rows.map(renderRow)}</ol>}
        {skipped > 0 && <p className="muted list-import-skipped">{plural(skipped, 'línea ignorada', 'líneas ignoradas')} (encabezados, secciones o lugares vacíos).</p>}

        {summary.create > 0 && <fieldset className="picker-field list-import-defaults">
          <legend>⭐ Media inicial de los nuevos</legend>
          <p className="muted">Se usa para quienes no tengan una media propia. Después podés afinarla desde el Plantel.</p>
          <div className="list-import-default-fields">
            <label className="field-label">Media<input type="number" inputMode="decimal" min="0" max={scale} step="any" value={rating} disabled={applying} onChange={(event) => setRating(event.target.value)} /></label>
            <div className="chip-row" role="radiogroup" aria-label="Qué tan seguro estás">{confidenceLevels.map(({ value, label }) => <button type="button" role="radio" aria-checked={confidence === value} className={confidence === value ? 'selected' : ''} key={value} disabled={applying} onClick={() => setConfidence(value)}>{label}</button>)}</div>
          </div>
          <small className="muted" role="status">{sharedValid ? `Arrancan en ${decimal(sharedRating)}. ${priorHint(priorFromNumber(sharedRating, confidence, scale).sd, scale)}` : `Ingresá una media entre 0 y ${scale}.`}</small>
        </fieldset>}

        {hasSelection && <label className="list-import-replace"><input type="checkbox" checked={replace} disabled={applying} onChange={(event) => setReplace(event.target.checked)} />Reemplazar la convocatoria actual <small>(los fijados a un equipo se mantienen)</small></label>}
        {error && <p className="detail-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="cancel-button" disabled={applying} onClick={() => setRows(null)}>← Editar texto</button>
          <button type="button" className="save-player" disabled={!ready || applying} onClick={() => void apply()}>
            {applying ? 'Aplicando…' : summary.toConfirm ? `Confirmá ${plural(summary.toConfirm, 'nombre', 'nombres')}` : `Convocar ${callupSize} ✓`}
          </button>
        </div>
      </>}
    </section>
  </div>
}

