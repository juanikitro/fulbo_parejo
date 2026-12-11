import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { chemistryPairsFromHistory, chemistryScores, type ChemistryPair, type PairChemistry } from './domain/chemistry'
import { groupCallupPlayers } from './domain/callup'
import { RATING_MIN, RATING_SCALE, performanceLevels, type PerformanceRating, type RecordedResult } from './domain/elo'
import { buildSubstitutionDraft, type SubstitutionSlot } from './domain/historySubstitutions'
import { parseInitialRating, requestedBaseRating } from './domain/initialRating'
import { createMatchProposal, findComparableSwap } from './domain/matchmaking'
import { assignLineups } from './domain/lineup'
import { planGuestMatch as defaultGuestMatchPlanner, projectDraftShare } from './domain/matchFlow'
import { addMatchGuest, canRecordMatchProposal, createGuestMatchProposal, type GuestMatchPlanner, type GuestMatchProposal, type MatchGuest } from './domain/matchGuests'
import { describeMatchProposal } from './domain/matchmakingExplanation'
import { nextCallupSelection, type ApplyPlan } from './domain/callupListReview'
import { createListedPlayers, type CreateOutcome } from './lib/callupListCreate'
import type { ListApplyOptions } from './views/WhatsAppListImport'
import { formatMatchHeader, type MatchDetails } from './domain/publicMatch'
import { noTeamAssignments, swapDraftPlayers, TeamAssignmentError, type DraftTeam, type TeamAssignments } from './domain/teamAssignments'
import { openModalDialog, useBackLayer, useTabHistory } from './lib/backStack'
import { useSheet } from './lib/sheetGestures'
import { syncAppBadge } from './lib/appBadge'
import { applyThemeColor } from './lib/themeColor'
import { createViewTransition, prefersReducedMotion, scrollTopBehavior } from './lib/viewTransition'
import { SkeletonRows } from './views/Skeleton'
import { haptic } from './lib/haptics'
import { advanceContactQueue, contactQueueProgress, createContactQueue, currentContact, type ContactQueue } from './lib/contactQueue'
import { parseStartupIntent, resolveStartupIntent, stripStartupParams } from './lib/startupIntent'
import { useDelegatedLongPress } from './lib/longPress'
import { useDragSwap, type DragItem } from './lib/dragSwap'
import { useWakeLock } from './lib/wakeLock'
import { renderTeamsImage, shareTeamsImage } from './lib/teamsImage'
import { PlayerPreviewSheet } from './views/PlayerPreviewSheet'
import { useConfirm } from './views/ConfirmSheet'
import { GoalStepper } from './views/GoalStepper'
import { TeamAssignmentControls } from './views/TeamAssignmentControls'
import { CallupGroupChips } from './views/CallupGroupChips'
import HistorySubstitutions from './views/HistorySubstitutions'
import { certaintyLabel, certaintyLevel, priorHint, resolvePrior, type PriorConfidence, type PriorMode } from './domain/initialRating'
import { isGoalkeeper, operationalRating, type MatchProposal, type Player, type Position, type Team } from './domain/types'
import type { ProposalPlayer } from './domain/matchProposalContract'
import { playerColors, playerIcons } from './data/catalog'
import { formatMatchShareText, formatMatchShareTitle, formatSharedPlayerName, formatShareMovement } from './lib/matchShare'
import { acceptRosterInvitation, applyRatingAssessment, createPlayer, createRoster, createRosterInvitation, deleteMyAccount, findExistingRosterId, getRosterRole, listRosterAccess, loadAccountDeletionPreview, loadAccessibleRosters, loadActiveRosterId, saveActiveRosterId, loadChemistryHistory, loadHistory, loadLatestPlayerOffsets, loadPlayerMatchHistory, loadPlayers, loadProposalCatalog, manageMatchHistory, recordGuestMatch, recordMatch, renameRoster, resetPlayerLearning, removeRosterAccess, setArchived, transferRosterOwnership, updatePlayer, updateRosterAccessRole, listMyPlayers, type HistoryEntry, type PlayerMatchHistoryEntry, type RosterSummary } from './lib/repository'
import { authErrorMessage } from './lib/authCallback'
import { isTransientError, retry } from './lib/retry'
import { adminHash } from './admin/metrics'
import { myPlayerCardModel, readPlayerLinkToken, rememberPendingPlayerLink } from './lib/playerLink'
import { buildPlayerCard } from './domain/playerCard'
import { browserStorage, clearPendingInvite, loadRosterForRole, readInviteToken, rememberPendingInvite, resolveStartupRoster, type StartupDeps, type StartupRoster } from './lib/rosterStartup'
import { canInviteRole, canManageRosterAccess, generateWhatsAppInvitation, runOnce, type RosterAccessEntry, type RosterRole } from './lib/rosterAccess'
import GuestMatchTab from './views/GuestMatchTab'
import RosterAccessDialog from './views/RosterAccessDialog'
import AccountDialog from './views/AccountDialog'
import RosterNameEditor from './views/RosterNameEditor'
import RosterSwitcher, { RosterSwitchConfirm } from './views/RosterSwitcher'
import MatchGuestEditor from './views/MatchGuestEditor'
import { emptyMatchDetails, MatchDetailsFields, PublicMatchLink } from './views/PublicMatchShare'
import { PositionPicker } from './views/PositionPicker'
import InstallPrompt, { InstallAppButton, useInstallPrompt } from './views/InstallPrompt'
import { clearLocalSession, signInWithGoogle, signOut, supabase } from './lib/supabase'
import { browserPushEnv, disablePush, syncPushSubscription } from './lib/pushNotifications'
import { DEMO_USER_ID } from './lib/demoRepository'
import { browserGuestRepository, GUEST_USER_ID, guestPlayersFromNames, parsePlayerNames, readGuestMode, sampleGuestPlayers, writeGuestMode } from './lib/guestMode'
import { setGuestRepository } from './lib/repository'
import { GuestBanner, GuestQuickStart, LoginGateDialog, type LoginReason } from './views/GuestMode'
import type { GuestImportOutcome } from './views/GuestImportGate'

const SquadTab = lazy(() => import('./views/SquadTab'))
const HistoryTab = lazy(() => import('./views/HistoryTab'))
const RatingAssessment = lazy(() => import('./views/RatingAssessment'))
const PlayerDetail = lazy(() => import('./views/PlayerDetail'))
const PlayerChemistryPanel = lazy(() => import('./views/PlayerChemistryPanel'))
const LandingPage = lazy(() => import('./views/LandingPage'))
const AdminPage = lazy(() => import('./views/AdminPage'))
const WhatsAppListImport = lazy(() => import('./views/WhatsAppListImport'))
const GuestImportGate = lazy(() => import('./views/GuestImportGate'))
const MyPlayerPage = lazy(() => import('./views/MyPlayerPage'))
const PlayerCard = lazy(() => import('./views/PlayerCard'))
const PlayerAccountLink = lazy(() => import('./views/PlayerAccountLink'))
const myCardHash = (hash: string) => hash === '#/mi-ficha'
// A shared device must not keep receiving the previous account's notices: drop its push
// subscription (server and browser) before signing out, without letting a stuck service worker block it.
const signOutAndForgetDevice = async () => {
  await Promise.race([disablePush(browserPushEnv()), new Promise((resolve) => setTimeout(resolve, 3000))])
  await signOut()
}

type Tab = 'squad' | 'match' | 'history'
const isTab = (value: unknown): value is Tab => value === 'squad' || value === 'match' || value === 'history'
type ThemePreference = 'system' | 'light' | 'dark'

const themeStorageKey = 'fulbo-parejo-theme-preference'
// Railway puts the API services to sleep when idle; the first requests after waking fail with 502/503 for a few seconds.
const rosterLoadRetry = { delaysMs: [1000, 2000, 3000, 4000, 5000], shouldRetry: isTransientError }
const fmt = (value: number) => value.toFixed(2)
const blankDraft = {
  name: '', baseRating: '50', preferredPosition: '', secondaryPosition: '', icon: playerIcons[0], color: playerColors[0],
  priorMode: 'number' as PriorMode, confidence: 'medium' as PriorConfidence, anchorAbove: '', anchorBelow: '', votes: [] as string[], voteInput: '',
}
const performanceSymbols: Record<PerformanceRating, string> = { '-2': '↓', '-1': '↘', 0: '−', 1: '↗', 2: '↑' }

function parseGoalDrafts(drafts: ReadonlyMap<string, string>) {
  return new Map([...drafts].map(([id, draft]) => {
    const count = draft === '' ? null : Number(draft)
    if (count !== null && (!Number.isInteger(count) || count < 0 || count > 2_147_483_647)) {
      throw new Error('Los goles por jugador deben ser un número entero no negativo.')
    }
    return [id, count]
  }))
}

function loadThemePreference(): ThemePreference {
  try {
    const value = window.localStorage.getItem(themeStorageKey)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch { return 'system' }
}

function ThemeSelector({ preference, onChange }: { preference: ThemePreference; onChange: (preference: ThemePreference) => void }) {
  const modes: readonly ThemePreference[] = ['system', 'light', 'dark']
  const icons = { system: '◐', light: '☀', dark: '☾' }
  const labels = { system: 'Sistema', light: 'Claro', dark: 'Oscuro' }
  const next = modes[(modes.indexOf(preference) + 1) % modes.length]
  return <button type="button" className="theme-toggle" aria-label={`Cambiar apariencia. Modo actual: ${labels[preference]}. Siguiente: ${labels[next]}.`} title={`Modo ${labels[preference]}`} onClick={() => onChange(next)}>{icons[preference]}</button>
}

function SystemHelpButton({ onOpen }: { onOpen: () => void }) {
  return <button type="button" className="system-help-button" aria-label="Abrir ayuda: cómo funciona Fulbo Parejo" aria-haspopup="dialog" title="Cómo funciona Fulbo Parejo" onClick={onOpen}>i</button>
}

function OffsetIndicator({ offset }: { offset: number | undefined }) {
  if (!offset) return null
  const positive = offset > 0
  return <small className={`rating-offset ${positive ? 'positive-offset' : 'negative-offset'}`} aria-label={`${positive ? 'Subió' : 'Bajó'} ${Math.abs(offset).toFixed(2)} puntos`}>{positive ? '↑' : '↓'} {positive ? '+' : ''}{fmt(offset)}</small>
}

function NavIcon({ tab }: { tab: 'squad' | 'match' | 'history' }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{tab === 'squad'
    ? <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8" /></>
    : tab === 'match'
      ? <><circle cx="12" cy="12" r="9" /><path d="m12 7.5 4.3 3.1-1.6 5h-5.4l-1.6-5Z" /><path d="M12 3v4.5M3.4 9.3l4.3 1.3M20.6 9.3l-4.3 1.3M6.7 19.3l2.6-3.7M17.3 19.3l-2.6-3.7" /></>
      : <><rect x="4" y="3.5" width="16" height="17" rx="2.5" /><path d="M8 8.5h8M8 12h8M8 15.5h5" /></>}</svg>
}

function TabLoader({ label = 'Cargando…', panel = false }: { label?: string; panel?: boolean }) {
  return <SkeletonRows label={label} panel={panel} />
}

function NoticeToast({ message, onClose, action }: { message: string; onClose: () => void; action?: { label: string; onAction: () => void } }) {
  return <aside className="notice-toast" role="status" aria-live="polite"><span className="notice-toast-icon" aria-hidden="true">✦</span><p>{message}</p>{action && <button type="button" className="notice-toast-action" onClick={action.onAction}>{action.label}</button>}<button type="button" aria-label="Cerrar notificación" onClick={onClose}>×</button></aside>
}

const priorModes: { value: PriorMode; label: string }[] = [{ value: 'number', label: 'Número' }, { value: 'compare', label: 'Comparar' }, { value: 'votes', label: 'Votos' }]
const confidenceLevels: { value: PriorConfidence; label: string }[] = [{ value: 'low', label: 'Poco seguro' }, { value: 'medium', label: 'Bastante' }, { value: 'high', label: 'Muy seguro' }]
const decimal = (value: number) => value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Only for new players: the starting mean comes from a number, a comparison with teammates, or several people's votes.
function InitialRatingSection({ draft, players, scale, rosterMean, onChange }: { draft: typeof blankDraft; players: readonly Player[]; scale: number; rosterMean: number; onChange: (draft: typeof blankDraft) => void }) {
  const ranked = [...players].sort((a, b) => b.learnedRating - a.learnedRating || a.name.localeCompare(b.name, 'es-AR'))
  const ratingOf = (id: string) => players.find((player) => player.id === id)?.learnedRating
  const above = draft.anchorAbove ? ratingOf(draft.anchorAbove) : undefined
  const below = draft.anchorBelow ? ratingOf(draft.anchorBelow) : undefined
  const votes = draft.votes.map(Number)
  const inconsistent = above !== undefined && below !== undefined && above > below
  const prior = resolvePrior({ mode: draft.priorMode, value: parseInitialRating(draft.baseRating), confidence: draft.confidence, above, below, votes }, rosterMean, scale)
  const addVote = () => {
    const value = Number(draft.voteInput)
    if (!draft.voteInput.trim() || !Number.isFinite(value) || value < RATING_MIN || value > scale) return
    onChange({ ...draft, votes: [...draft.votes, String(value)], voteInput: '' })
  }
  const moveMode = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = priorModes[(index + step + priorModes.length) % priorModes.length]!
    onChange({ ...draft, priorMode: next.value })
    requestAnimationFrame(() => document.getElementById(`prior-mode-${next.value}`)?.focus())
  }
  const anchorSelect = (id: string, label: string, value: string, excluded: string, field: 'anchorAbove' | 'anchorBelow') =>
    <label className="field-label" htmlFor={id}>{label}<select id={id} value={value} onChange={(event) => onChange({ ...draft, [field]: event.target.value })}>
      <option value="">Sin elegir</option>
      {ranked.filter((player) => player.id !== excluded).map((player) => <option key={player.id} value={player.id}>{player.name} · {decimal(player.learnedRating)}</option>)}
    </select></label>
  return <fieldset className="picker-field initial-rating">
    <legend>⭐ Media inicial</legend>
    <div className="segmented" role="radiogroup" aria-label="Cómo estimar la media inicial">
      {priorModes.map(({ value, label }, index) => <button type="button" role="radio" id={`prior-mode-${value}`} aria-checked={draft.priorMode === value} tabIndex={draft.priorMode === value ? 0 : -1} className={draft.priorMode === value ? 'selected' : ''} key={value} onKeyDown={(event) => moveMode(event, index)} onClick={() => onChange({ ...draft, priorMode: value })}>{label}</button>)}
    </div>
    {draft.priorMode === 'number' && <>
      <label className="field-label">Media estimada<input type="number" inputMode="decimal" enterKeyHint="done" min={RATING_MIN} max={scale} step="any" required value={draft.baseRating} onChange={(event) => onChange({ ...draft, baseRating: event.target.value })} /></label>
      <div className="chip-row" role="radiogroup" aria-label="Qué tan seguro estás">{confidenceLevels.map(({ value, label }) => <button type="button" role="radio" aria-checked={draft.confidence === value} className={draft.confidence === value ? 'selected' : ''} key={value} onClick={() => onChange({ ...draft, confidence: value })}>{label}</button>)}</div>
    </>}
    {draft.priorMode === 'compare' && <>
      <p className="muted">Ubicalo entre jugadores que ya conocés. Alcanza con elegir uno solo.</p>
      {anchorSelect('anchor-above', 'Juega mejor que…', draft.anchorAbove, draft.anchorBelow, 'anchorAbove')}
      {anchorSelect('anchor-below', 'Juega peor que…', draft.anchorBelow, draft.anchorAbove, 'anchorBelow')}
      {inconsistent && <p className="detail-error" role="alert">No puede jugar mejor que alguien que juega mejor que él: revisá la elección.</p>}
    </>}
    {draft.priorMode === 'votes' && <>
      <p className="muted">Sumá la media que le pondría cada persona. Con más votos, la estimación es más firme.</p>
      <div className="vote-entry"><input type="number" inputMode="decimal" min={RATING_MIN} max={scale} step="any" aria-label="Voto de una persona" enterKeyHint="done" placeholder="Ej. 65" value={draft.voteInput} onChange={(event) => onChange({ ...draft, voteInput: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addVote() } }} /><button type="button" className="cancel-button" onClick={addVote}>Sumar voto</button></div>
      {draft.votes.length > 0 && <ul className="chip-row vote-list" aria-label="Votos cargados">{draft.votes.map((vote, index) => <li key={`${index}-${vote}`}><button type="button" className="vote-chip" aria-label={`Quitar voto ${vote}`} onClick={() => onChange({ ...draft, votes: draft.votes.filter((_, at) => at !== index) })}>{decimal(Number(vote))} ×</button></li>)}</ul>}
    </>}
    <div className="prior-result" role="status" aria-live="polite">
      {prior && !inconsistent
        ? <><span className="prior-result-label">Arranca en </span><strong className="prior-result-value">{decimal(prior.mean)}<span> ± {decimal(prior.sd)}</span></strong><span className={`certainty certainty-${certaintyLevel(prior.sd, scale)}`}><i aria-hidden="true" />{certaintyLabel(prior.sd, scale)}</span><small>{priorHint(prior.sd, scale)}</small></>
        : <small>{draft.priorMode === 'number' ? `Ingresá una media entre ${RATING_MIN} y ${scale}.` : 'Completá los datos para ver con qué media arranca.'}</small>}
    </div>
  </fieldset>
}

function PlayerEditor({
  draft,
  editingPlayer,
  players,
  saving,
  queue,
  onFinishQueue,
  onClose,
  onSubmit,
  onChange,
}: {
  draft: typeof blankDraft
  editingPlayer: Player | null
  players: readonly Player[]
  saving: boolean
  /** Position in the contact import queue, when the form was opened from it. */
  queue: { position: number; total: number } | null
  onFinishQueue: () => void
  onClose: () => void
  onSubmit: (event: React.FormEvent) => void
  onChange: (draft: typeof blankDraft) => void
}) {
  const changePrimary = (position: Position | '') => onChange({
    ...draft,
    preferredPosition: position,
    secondaryPosition: !position || draft.secondaryPosition === position ? '' : draft.secondaryPosition,
  })
  const scale = RATING_SCALE
  const rosterMean = players.length ? players.reduce((sum, player) => sum + player.learnedRating, 0) / players.length : scale / 2
  const previewMean = editingPlayer ? parseInitialRating(draft.baseRating) : resolvePrior({ mode: draft.priorMode, value: parseInitialRating(draft.baseRating), confidence: draft.confidence, above: draft.anchorAbove ? players.find(({ id }) => id === draft.anchorAbove)?.learnedRating : undefined, below: draft.anchorBelow ? players.find(({ id }) => id === draft.anchorBelow)?.learnedRating : undefined, votes: draft.votes.map(Number) }, rosterMean, scale)?.mean ?? null
  const sheet = useSheet<HTMLFormElement>(onClose)
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <form ref={sheet} className="player-form player-modal" role="dialog" aria-modal="true" aria-labelledby="player-editor-title" onMouseDown={(event) => event.stopPropagation()} onSubmit={onSubmit}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading"><div><p className="eyebrow">{editingPlayer ? 'EDITAR JUGADOR' : 'NUEVO JUGADOR'}</p><h2 id="player-editor-title">{editingPlayer ? editingPlayer.name : 'Sumá al plantel'}</h2></div><button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
      {queue && <div className="contact-queue" role="status"><span>{queue.position} de {queue.total}</span><button type="button" className="contact-queue-finish" onClick={onFinishQueue}>Terminar</button></div>}
      <label className="field-label">🧑 Nombre<input autoFocus autoComplete="off" autoCapitalize="words" enterKeyHint="next" placeholder="Ej. Juan" value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} /></label>
      {editingPlayer
        ? <label className="field-label">⭐ Media inicial<input type="number" inputMode="decimal" enterKeyHint="done" min={RATING_MIN} max={RATING_SCALE} step="any" required value={draft.baseRating} onChange={(event) => onChange({ ...draft, baseRating: event.target.value })} /></label>
        : <InitialRatingSection draft={draft} players={players} scale={scale} rosterMean={rosterMean} onChange={onChange} />}
      <fieldset className="picker-field"><legend>⚽ Posición preferida</legend><PositionPicker label="Posición preferida" value={draft.preferredPosition as Position | ''} onChange={changePrimary} /></fieldset>
      <fieldset className="picker-field"><legend>Posición secundaria <small>Opcional</small></legend><PositionPicker label="Posición secundaria" value={draft.secondaryPosition as Position | ''} excluded={draft.preferredPosition as Position || undefined} onChange={(position) => onChange({ ...draft, secondaryPosition: position })} /></fieldset>
      <fieldset className="picker-field"><legend>🙂 Ícono</legend><div className="icon-picker player-icon-grid">{playerIcons.map((icon) => <button type="button" className={draft.icon === icon ? 'selected' : ''} aria-label={icon === '🦶' ? 'Usar pie desnudo' : `Usar ${icon}`} aria-pressed={draft.icon === icon} key={icon} onClick={() => onChange({ ...draft, icon })}>{icon}</button>)}</div></fieldset>
      <fieldset className="picker-field"><legend>🎨 Color <span className="color-value">{draft.color}</span></legend><div className="color-picker">{playerColors.map((color) => <button type="button" className={draft.color === color ? 'selected' : ''} aria-label={`Usar color ${color}`} aria-pressed={draft.color === color} key={color} onClick={() => onChange({ ...draft, color })}><i style={{ backgroundColor: color }} /></button>)}</div></fieldset>
      <div className="player-preview"><span style={{ backgroundColor: draft.color }}>{draft.icon}</span><strong>{draft.name || 'Tu jugador'}</strong><small>{previewMean === null ? '–' : decimal(previewMean)} de media</small></div>
      <button className="save-player" disabled={saving}>{editingPlayer ? 'Guardar cambios ✓' : 'Crear jugador ✓'}</button>
    </form>
  </div>
}

function MatchmakingExplanationControl({ proposal, manuallyAdjusted }: { proposal: MatchProposal; manuallyAdjusted: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { summary, criteria } = describeMatchProposal(proposal, { manuallyAdjusted })
  return <>
    <button type="button" className="balance-explanation-trigger" aria-label={`Explicar el armado: diferencia ${fmt(proposal.balanceGap)}`} aria-haspopup="dialog" onClick={() => { if (dialog.current && !dialog.current.open) openModalDialog(dialog.current) }}>Δ {fmt(proposal.balanceGap)}</button>
    <dialog ref={dialog} className="result-modal balance-explanation-dialog" aria-labelledby="balance-explanation-title" onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close() }}>
      <div className="form-heading"><div><p className="eyebrow">ARMADO</p><h2 id="balance-explanation-title">Cómo quedaron los equipos</h2></div><form method="dialog"><button type="submit" aria-label="Cerrar" autoFocus>×</button></form></div>
      <p>{summary}</p>
      <details><summary>Ver criterios</summary><ul>{criteria.map((criterion) => <li key={criterion}>{criterion}</li>)}</ul></details>
    </dialog>
  </>
}

export function ResultEditor({ result, goalDifference, saving, participants, performanceRatings, goalDrafts, existingGoals, substitutions, onClose, onGoalDifferenceChange, onPerformanceChange, onPlayerGoalsChange, onSave, onResultChange }: {
  result: RecordedResult
  goalDifference: string
  saving: boolean
  participants: (Pick<Player, 'id' | 'name' | 'icon' | 'color'> & { kind?: 'guest' | 'roster' })[]
  performanceRatings: ReadonlyMap<string, PerformanceRating>
  goalDrafts: ReadonlyMap<string, string>
  existingGoals?: ReadonlyMap<string, number | null | undefined>
  substitutions?: React.ReactNode
  onClose: () => void
  onGoalDifferenceChange: (value: string) => void
  onPerformanceChange: (playerId: string, rating: PerformanceRating) => void
  onPlayerGoalsChange: (playerId: string, value: string) => void
  onSave: () => void
  onResultChange?: (result: RecordedResult) => void
}) {
  const resultLabel = result === 'teamOne' ? '🏳️ Ganó Claro' : result === 'teamTwo' ? '🌑 Ganó Oscuro' : '🤝 Empate'
  const sheet = useSheet<HTMLElement>(onClose)
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section ref={sheet} className="result-modal" role="dialog" aria-modal="true" aria-labelledby="result-editor-title" onMouseDown={(event) => event.stopPropagation()}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading"><div><p className="eyebrow">3 · RESULTADO</p><h2 id="result-editor-title">Registrar partido</h2></div><button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
      {onResultChange ? <div className="modal-result-actions"><button type="button" className={result === 'teamOne' ? 'selected orange-result' : 'orange-result'} onClick={() => onResultChange('teamOne')}>Ganó Claro</button><button type="button" className={result === 'draw' ? 'selected draw-result' : 'draw-result'} onClick={() => onResultChange('draw')}>Empate</button><button type="button" className={result === 'teamTwo' ? 'selected blue-result' : 'blue-result'} onClick={() => onResultChange('teamTwo')}>Ganó Oscuro</button></div> : <p className="result-choice">{resultLabel}</p>}
      <label className="field-label" htmlFor="goal-difference">🥅 Diferencia de goles <small>opcional</small><input id="goal-difference" type="number" inputMode="numeric" enterKeyHint="done" min="0" step="1" placeholder="Ej. 2" value={goalDifference} onChange={(event) => onGoalDifferenceChange(event.target.value)} /></label>
      {substitutions}
      <fieldset className="performance-field"><legend>⭐ ¿Cómo jugó cada uno?</legend><p>Normal está seleccionado por defecto.</p><div className="performance-list">{participants.map((player) => { if (player.kind === 'guest') return <div className="performance-player guest-performance-player" key={player.id}><span style={{ backgroundColor: player.color }}>{player.icon}</span><div className="performance-name"><strong>{player.name}</strong><small>Invitado</small></div><GoalStepper name={player.name} value={goalDrafts.get(player.id) ?? ''} onChange={(value) => onPlayerGoalsChange(player.id, value)} /></div>; const rating = performanceRatings.get(player.id) ?? 0; return <div className="performance-player" key={player.id}><span style={{ backgroundColor: player.color }}>{player.icon}</span><div className="performance-name"><strong>{player.name}</strong><small>{performanceLevels.find((level) => level.value === rating)!.label}</small></div><div className="performance-options" role="group" aria-label={`Cómo jugó ${player.name}`}>{performanceLevels.map(({ value, label }) => <button type="button" aria-label={`${player.name}: ${label}`} aria-pressed={rating === value} className={`performance-option performance-${value + 2}${rating === value ? ' selected' : ''}`} key={value} title={label} onClick={() => onPerformanceChange(player.id, value)}>{performanceSymbols[value]}</button>)}</div><GoalStepper name={player.name} value={String(goalDrafts.get(player.id) ?? existingGoals?.get(player.id) ?? '')} onChange={(value) => onPlayerGoalsChange(player.id, value)} /></div>})}</div></fieldset>
      <div className="modal-actions"><button type="button" className="cancel-button" onClick={onClose}>Cancelar</button><button className="save-player" disabled={saving} onClick={onSave}>Guardar resultado ✓</button></div>
    </section>
  </div>
}

function RatingInfo({ onClose }: { onClose: () => void }) {
  const sheet = useSheet<HTMLElement>(onClose)
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section ref={sheet} className="result-modal rating-info-modal" role="dialog" aria-modal="true" aria-labelledby="rating-info-title" onMouseDown={(event) => event.stopPropagation()}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading"><div><p className="eyebrow">GUÍA DEL SISTEMA</p><h2 id="rating-info-title">Cómo funciona Fulbo Parejo</h2></div><button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
      <div className="rating-info-content">
        <section><h3>La media y su incertidumbre</h3><p>Cada jugador tiene una <strong>media</strong> (cuánto se estima que rinde) y una <strong>incertidumbre</strong> (cuán segura es esa estimación). Los jugadores nuevos arrancan con mucha incertidumbre; los habituales, con poca.</p><p>La <strong>media inicial</strong> es el punto de partida y pesa cada vez menos a medida que se acumulan partidos. La media que usa Nuevo partido para equilibrar los equipos es la media actual.</p></section>
        <section><h3>Cómo se arman los equipos</h3><p>La app divide a los convocados en dos equipos de la misma cantidad y busca reducir al mínimo la diferencia entre sus medias operativas.</p><p><strong>Posiciones y arqueros:</strong> se tienen en cuenta como un ajuste suave. Si hay dos o más PO, intenta dejar uno por equipo; si hay uno solo, compensa al equipo que queda sin arquero. Las demás posiciones ayudan a repartir líneas y puestos, pero no son una formación obligatoria.</p><p><strong>Cantidad impar:</strong> prueba dejar fuera a cada convocado y elige al no asignado que permite el armado más equilibrado. No aplica rotación automática.</p></section>
        <section><h3>Cómo se actualizan las medias</h3><p>Después de cada partido, la app compara la diferencia de goles que esperaba (según las medias promedio de cada equipo) con la real, y mueve a todos en proporción a su incertidumbre: los nuevos se mueven rápido y los habituales despacio.</p><p>Las goleadas tienen un tope para que un resultado extremo no descontrole las medias. Cuando no se cargó la diferencia de goles, el resultado cuenta como una victoria o derrota corta.</p></section>
        <section><h3>Cómo jugó cada uno</h3><p>La valoración individual reparte el crédito <strong>dentro de cada equipo</strong>: quien jugó muy bien se lleva una parte mayor del resultado y quien jugó muy mal, menor. Se compensa dentro del equipo, así que no infla ni deflaciona la escala general.</p></section>
        <section><h3>Reajustar medias</h3><p>El botón <strong>Reajustar medias</strong> en Plantel te deja ordenar a los jugadores comparándolos de a dos. El orden se suma como evidencia extra, no pisa las medias: quienes tienen más incertidumbre se mueven más.</p></section>
        <section><h3>Química de los equipos</h3><p>La app aprende qué jugadores rinden mejor juntos según los partidos que compartieron en el mismo equipo.</p><p>Una victoria suma química, un empate suma menos y una derrota resta. Cuantos más partidos compartan, más confiable será esa señal.</p><p>Al armar equipos, la química sólo ajusta de forma gradual el equilibrio de medias y posiciones: busca juntar duplas que funcionan y separar las que vienen rindiendo peor.</p></section>
        <section><h3>Pizarra e intercambios</h3><p>La pizarra muestra a cada equipo sobre la cancha según la posición preferida de sus jugadores. Es sólo una representación visual: no cambia el armado, las medias ni el resultado.</p><p>El botón ↔ propone un cambio con un rival de posición o línea comparable y de media cercana. En modo custom, podés elegir libremente un jugador de cada equipo para intercambiarlos; después el cambio de medias se muestra, pero no se rebalancea de forma automática.</p></section>
        <section><h3>Historial y correcciones</h3><p>Podés editar o borrar un resultado desde Historial. La app recalcula toda la historia de medias recorriendo los partidos guardados, para que el plantel refleje la corrección sin perder el resto del historial.</p></section>
        <a className="mayofy-credit" href="https://mayofy.vercel.app" target="_blank" rel="noopener noreferrer"><span>Fulbo Parejo está desarrollado por</span><img src="https://mayofy.vercel.app/_next/image?url=%2Fimages%2Fmayofy-wordmark.png&w=3840&q=70" alt="Mayofy" /></a>
      </div>
      <button type="button" className="save-player" onClick={onClose}>Entendido</button>
    </section>
  </div>
}

const pitchLayout: Record<Position, { left: number; top: number }> = {
  PO: { left: 50, top: 90 },
  DFI: { left: 18, top: 68 }, DFC: { left: 50, top: 68 }, DFD: { left: 82, top: 68 },
  MI: { left: 18, top: 46 }, MC: { left: 50, top: 46 }, MD: { left: 82, top: 46 },
  EI: { left: 18, top: 24 }, DC: { left: 50, top: 24 }, ED: { left: 82, top: 24 },
}

type PitchPlayer = Pick<Player, 'id' | 'name' | 'icon' | 'color' | 'preferredPosition'> & { secondaryPosition?: Position; kind?: 'guest' | 'roster' }
type PitchTeam = { name: string; players: readonly PitchPlayer[]; operationalRating?: number }
type PitchSpot = PitchPlayer & { position?: Position; secondary: boolean }

// Places each player in the role the matcher fields: primary position, or secondary when it evens the match.
function pitchLineup(team: PitchTeam, opponent: PitchTeam): PitchSpot[] {
  const members = ({ players }: PitchTeam) => players.map((player) =>
    ({ ...player, rating: 'baseRating' in player ? operationalRating(player as Player) : undefined }))
  const { lineups: [lineup] } = assignLineups(members(team), members(opponent))
  return team.players.map((player, index) => ({ ...player, position: lineup[index]?.position, secondary: lineup[index]?.source === 'secondary' }))
    .sort((a, b) => Number(isGoalkeeper(b.position)) - Number(isGoalkeeper(a.position)))
}

const pitchLabel = (player: PitchSpot) =>
  player.secondary && player.position ? `${formatSharedPlayerName(player)} (${player.position})` : formatSharedPlayerName(player)

function pitchCoordinates(player: PitchSpot, players: PitchSpot[]) {
  const layout = player.position ? pitchLayout[player.position] : { left: 50, top: 50 }
  const matching = players.filter((entry) => entry.position === player.position)
  const offset = (matching.findIndex((entry) => entry.id === player.id) - (matching.length - 1) / 2) * 14
  return { left: Math.min(90, Math.max(10, layout.left + offset)), top: layout.top }
}

function Pitch({ team, opponent }: { team: PitchTeam; opponent: PitchTeam }) {
  const players = pitchLineup(team, opponent)
  return <div className="pitch" aria-label={`Cancha ${team.name}`}><span className="centre-circle" />{players.map((player) => {
    const coordinate = pitchCoordinates(player, players)
    const label = pitchLabel(player)
    return <div className={player.secondary ? 'pitch-player secondary-role' : 'pitch-player'} key={player.id} style={{ left: `${coordinate.left}%`, top: `${coordinate.top}%` }} title={player.secondary ? `${label}: posición secundaria` : label}><span aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</span><small>{formatSharedPlayerName(player)}</small></div>
  })}</div>
}

function downloadJson(players: Player[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), players }, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'fulbo-matchmaking.json'; anchor.click(); URL.revokeObjectURL(url)
}

async function shareMatch(teamOne: PitchTeam, teamTwo: PitchTeam, options: {
  rosterName?: string
  latestOffsets?: ReadonlyMap<string, number>
  unassigned?: PitchPlayer
  header?: string
}) {
  // The optional venue/time line sits under the title and pushes the rest down.
  const headerOffset = options.header ? 46 : 0
  const rosterHeight = Math.max(teamOne.players.length, teamTwo.players.length) * 36
  const pitchTop = 286 + headerOffset + rosterHeight + (options.unassigned ? 32 : 0)
  const text = formatMatchShareText(teamOne, teamTwo, options.unassigned, { header: options.header })
  const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = pitchTop + 760
  const context = canvas.getContext('2d')
  if (!context) { await navigator.clipboard?.writeText(text); return }
  context.fillStyle = '#102e22'; context.fillRect(0, 0, canvas.width, canvas.height)
  context.font = '900 58px Archivo Black, system-ui'
  const fulboWidth = context.measureText('Fulbo').width
  const wordmarkLeft = 540 - (fulboWidth + context.measureText('Parejo').width) / 2
  context.textAlign = 'left'
  context.fillStyle = '#fff5d6'; context.fillText('Fulbo', wordmarkLeft, 80)
  context.fillStyle = '#ef4444'; context.fillText('Parejo', wordmarkLeft + fulboWidth, 80)
  context.fillStyle = '#c9d7bf'; context.font = '700 24px Manrope, system-ui'; context.textAlign = 'center'
  context.fillText(formatMatchShareTitle(options.rosterName), 540, 120, 940)
  if (options.header) { context.fillStyle = '#f2b13f'; context.font = '800 30px Manrope, system-ui'; context.fillText(options.header, 540, 162, 940) }
  const drawPitch = (team: PitchTeam, opponent: PitchTeam, left: number, accent: string) => {
    const top = pitchTop; const size = 400
    context.fillStyle = '#20744b'; context.fillRect(left, top, size, 690)
    context.fillStyle = '#1a6741'; for (let stripe = 0; stripe < 8; stripe += 2) context.fillRect(left + stripe * 50, top, 50, 690)
    context.strokeStyle = '#d9f2c3'; context.lineWidth = 7; context.strokeRect(left + 8, top + 8, size - 16, 674); context.beginPath(); context.moveTo(left, top + 345); context.lineTo(left + size, top + 345); context.stroke(); context.beginPath(); context.arc(left + 200, top + 345, 60, 0, Math.PI * 2); context.stroke()
    const title = team.operationalRating === undefined ? team.name : `${team.name} · ${fmt(team.operationalRating / team.players.length)}`
    context.fillStyle = accent; context.fillRect(left, pitchTop - 78, size, 54); context.fillStyle = '#172018'; context.font = '900 28px Manrope, system-ui'; context.fillText(title, left + 200, pitchTop - 41, 376)
    const players = pitchLineup(team, opponent)
    players.forEach((player) => {
      const coordinate = pitchCoordinates(player, players)
      const x = left + (coordinate.left / 100) * size; const y = top + (coordinate.top / 100) * 690
      context.fillStyle = player.color; context.beginPath(); context.arc(x, y, 27, 0, Math.PI * 2); context.fill(); context.strokeStyle = '#fffbed'; context.lineWidth = 4; context.stroke()
      context.fillStyle = '#172018'; context.font = '22px system-ui'; context.fillText(player.icon, x, y + 8)
      context.fillStyle = '#fffbed'; context.font = '800 16px Manrope, system-ui'; context.fillText(pitchLabel(player), x, y - 39, 110)
    })
  }
  const drawRoster = (team: PitchTeam, left: number) => {
    context.textAlign = 'left'; context.fillStyle = '#fff5d6'; context.font = '800 26px Manrope, system-ui'
    team.players.forEach((player, index) => {
      const y = 164 + headerOffset + index * 36
      const label = `• ${formatSharedPlayerName(player)}`
      const movement = player.kind === 'guest' ? null : formatShareMovement(options.latestOffsets?.get(player.id))
      context.fillStyle = '#fff5d6'; context.fillText(label, left, y, movement ? 300 : 400)
      if (movement) {
        context.fillStyle = movement.color
        context.fillText(movement.text, left + Math.min(context.measureText(label).width, 300) + 14, y, 86)
      }
    })
    context.textAlign = 'center'
  }
  drawRoster(teamOne, 70); drawRoster(teamTwo, 610)
  if (options.unassigned) {
    context.fillStyle = '#fff5d6'; context.font = '800 24px Manrope, system-ui'
    context.fillText(`Sin asignar: ${formatSharedPlayerName(options.unassigned)}`, 540, 164 + headerOffset + rosterHeight, 940)
  }
  drawPitch(teamOne, teamTwo, 70, '#ffb36e'); drawPitch(teamTwo, teamOne, 610, '#9dc4ff')
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  const file = blob && new File([blob], 'partido.png', { type: 'image/png' })
  if (file && navigator.share && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return }
    catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return }
  }
  try { await navigator.clipboard?.writeText(text) }
  catch (error) { if (!blob) throw error }
  if (blob) { const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'partido.png'; anchor.click(); URL.revokeObjectURL(url) }
}

type MatchSide = 'teamOne' | 'teamTwo'
type SwapSelection = { playerId: string; team: MatchSide }

function TeamSwapDialog({ teams, manual, selection, assignments, onClose, onSelect }: {
  teams: Record<MatchSide, PitchTeam>
  manual: boolean
  selection: SwapSelection | null
  assignments: TeamAssignments
  onClose: () => void
  onSelect: (id: string, team: MatchSide) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useBackLayer(onClose)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog className="result-modal team-swap-dialog" ref={dialog} aria-labelledby="team-swap-title" onCancel={(event) => { event.preventDefault(); onClose() }}>
    <div className="form-heading"><h2 id="team-swap-title">Cambiar jugadores</h2>
      <button type="button" aria-label="Cerrar cambios de jugadores" onClick={onClose}>×</button></div>
    <p>{manual ? 'Elegí un jugador de cada equipo para intercambiarlos.' : 'Elegí un jugador y la app buscará un cambio compatible.'}</p>
    <div className="team-swap-groups">{(['teamOne', 'teamTwo'] as const).map((side) => <section key={side}>
      <h3>{teams[side].name}</h3>
      {teams[side].players.map((player) => <button type="button" key={player.id}
        disabled={assignments.has(player.id)}
        aria-pressed={manual ? selection?.playerId === player.id && selection.team === side : undefined}
        onClick={() => onSelect(player.id, side)}>{formatSharedPlayerName(player)}{assignments.has(player.id) && ' · Fijado'}</button>)}
    </section>)}</div>
  </dialog>
}

// Tab changes and the teams reveal crossfade through the View Transitions API (flushSync commits React inside the callback).
const viewTransition = createViewTransition(flushSync)

type AppGuestMatchPlanner = (...args: [...Parameters<GuestMatchPlanner>, PairChemistry, TeamAssignments?]) => ReturnType<GuestMatchPlanner>

export default function App({ planGuestMatch = defaultGuestMatchPlanner, onFirstRosterSaved }: { planGuestMatch?: AppGuestMatchPlanner; onFirstRosterSaved?: () => void }) {
  const configured = Boolean(supabase)
  const [themePreference, setThemePreference] = useState<ThemePreference>(loadThemePreference)
  const [sessionReady, setSessionReady] = useState(!configured)
  // Without Supabase settings the app opens the local demo roster (see lib/demoRepository) instead of the login.
  const [userId, setUserId] = useState<string | null>(configured ? null : DEMO_USER_ID)
  const actor = useRef<string | null>(configured ? null : DEMO_USER_ID)
  const isAccountCurrent = useCallback(() => userId !== null && actor.current === userId, [userId])
  const [adminRoute, setAdminRoute] = useState(() => adminHash(window.location.hash))
  const [adminAccess, setAdminAccess] = useState<{ userId: string; allowed: boolean } | null>(null)
  // Cuenta vinculada: "Mi ficha" opens from #/mi-ficha or from a ?ficha= link (kept across the Google login).
  const [cardToken] = useState(() => readPlayerLinkToken(window.location.search, browserStorage()))
  const [myCardRoute, setMyCardRoute] = useState(() => myCardHash(window.location.hash) || Boolean(cardToken))
  const [myCards, setMyCards] = useState<{ userId: string; count: number } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  // Guest mode (production only): the visitor tries the app on a roster kept in this browser.
  const [guestMode, setGuestMode] = useState(() => configured && readGuestMode())
  const [importSettled, setImportSettled] = useState<{ userId: string; message: string | null } | null>(null)
  const guestActive = configured && guestMode && !userId
  // Before any child renders: guest mode reads and writes only the local roster, never Supabase.
  setGuestRepository(guestActive ? browserGuestRepository() : null)

  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => setMessage(null), 5000)
    return () => window.clearTimeout(timeout)
  }, [message])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      const theme = themePreference === 'system' ? (media.matches ? 'dark' : 'light') : themePreference
      document.documentElement.dataset.theme = theme
      applyThemeColor(document, theme)
    }
    applyTheme()
    if (themePreference === 'system') media.addEventListener('change', applyTheme)
    return () => media.removeEventListener('change', applyTheme)
  }, [themePreference])

  useEffect(() => {
    const sync = () => { setAdminRoute(adminHash(window.location.hash)); if (myCardHash(window.location.hash)) setMyCardRoute(true) }
    window.addEventListener('hashchange', sync)
    sync()
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  useEffect(() => {
    if (!userId || !configured) { setAdminAccess(null); return }
    let active = true
    void import('./admin/api').then(({ isAdmin }) => isAdmin()).then((allowed) => {
      if (active && actor.current === userId) setAdminAccess({ userId, allowed })
    }).catch(() => { if (active && actor.current === userId) setAdminAccess({ userId, allowed: false }) })
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    if (!userId) { setMyCards(null); return }
    let active = true
    void listMyPlayers().then(async (mine) => {
      if (!active || actor.current !== userId) return
      setMyCards({ userId, count: mine.length })
      // An account that only has a linked player lands on its card instead of the roster onboarding.
      if (mine.length && !window.location.hash && !(await loadAccessibleRosters()).length && active && actor.current === userId) setMyCardRoute(true)
    }).catch(() => { if (active && actor.current === userId) setMyCards({ userId, count: 0 }) })
    return () => { active = false }
  }, [userId])

  const changeThemePreference = (preference: ThemePreference) => {
    try {
      if (preference === 'system') window.localStorage.removeItem(themeStorageKey)
      else window.localStorage.setItem(themeStorageKey, preference)
    } catch { /* The selected theme still applies for this session. */ }
    setThemePreference(preference)
  }

  useEffect(() => {
    const db = supabase
    if (!db) return
    let live = true
    let authEventReceived = false
    const sync = (id: string | null) => {
      if (!live) return
      if (actor.current !== id) setAdminAccess(null)
      // Refresh this device's push subscription for the signed-in account (never prompts).
      if (id && actor.current !== id) void syncPushSubscription(browserPushEnv(), id)
      actor.current = id
      setUserId(id)
      setSessionReady(true)
    }
    const { data: listener } = db.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true
      sync(session?.user.id ?? null)
    })
    void db.auth.getSession().then(({ data }) => {
      if (!authEventReceived) sync(data.session?.user.id ?? null)
    })
    return () => { live = false; listener.subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    const error = authErrorMessage()
    if (error) setMessage(`No se pudo iniciar sesión: ${error}`)
  }, [])

  const login = async () => {
    if (!configured) { setMessage('Conectá Supabase para usar tu plantel privado: faltan sus variables públicas en este entorno.'); return }
    rememberPendingInvite(window.location.search, browserStorage())
    rememberPendingPlayerLink(window.location.search, browserStorage())
    try { await signInWithGoogle() } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo iniciar sesión.') }
  }
  useEffect(() => {
    // A login with nothing left to import ends guest mode, so logging out shows the landing again.
    if (userId && configured && browserGuestRepository().countPlayers() === 0) { writeGuestMode(window.localStorage, false); setGuestMode(false) }
  }, [userId, configured])
  const startGuest = () => { writeGuestMode(window.localStorage, true); setGuestMode(true) }
  const exitGuest = () => { writeGuestMode(window.localStorage, false); setGuestMode(false) }
  const finishImport = useCallback((outcome: GuestImportOutcome) => {
    if (outcome.kind !== 'later') writeGuestMode(window.localStorage, false)
    if (outcome.kind !== 'later') setGuestMode(false)
    setImportSettled({ userId: actor.current ?? '', message: outcome.kind === 'imported'
      ? `Listo: tu plantel de prueba (${outcome.players} jugadores) quedó guardado en tu cuenta.`
      : outcome.kind === 'discarded' ? 'Borramos el plantel de prueba de este navegador.' : null })
  }, [])

  if (!sessionReady) return <main className="app-shell"><header className="topbar"><h1>Fulbo<em>Parejo</em></h1><ThemeSelector preference={themePreference} onChange={changeThemePreference} /></header><section className="panel"><h2>Cargando tu vestuario…</h2></section></main>
  if (!userId && guestActive) return <AuthenticatedApp key={GUEST_USER_ID} userId={GUEST_USER_ID} themePreference={themePreference} changeThemePreference={changeThemePreference} planGuestMatch={planGuestMatch} isAccountCurrent={() => true} canOpenAdmin={false}
    guest={{ onLogin: () => void login(), onExit: exitGuest }} />
  if (!userId) return <main className="landing-shell">{message && <NoticeToast message={message} onClose={() => setMessage(null)} />}<Suspense fallback={<TabLoader label="Armando la portada…" />}><LandingPage onLogin={() => void login()} onTry={startGuest} guestPlayers={configured ? browserGuestRepository().countPlayers() : 0} themeControl={<ThemeSelector preference={themePreference} onChange={changeThemePreference} />} /></Suspense></main>
  // After login, a guest roster left in this browser is offered to (or imported into) the account first.
  if (configured && importSettled?.userId !== userId && browserGuestRepository().countPlayers() > 0)
    return <Suspense fallback={<main className="app-shell"><TabLoader label="Revisando tu plantel de prueba…" /></main>}><GuestImportGate key={userId} userId={userId} guest={browserGuestRepository()} onDone={finishImport} /></Suspense>
  const canOpenAdmin = adminAccess?.userId === userId && adminAccess.allowed
  if (myCardRoute) {
    const openRoster = () => { if (myCardHash(window.location.hash)) window.location.hash = ''; setMyCardRoute(false) }
    return <Suspense fallback={<main className="app-shell"><TabLoader label="Abriendo tu ficha…" /></main>}><MyPlayerPage key={userId} token={cardToken}
      themeControl={<ThemeSelector preference={themePreference} onChange={changeThemePreference} />} onOpenRoster={openRoster}
      onLogout={() => { void signOutAndForgetDevice().catch((error) => setMessage(error instanceof Error ? error.message : 'No se pudo cerrar sesión.')) }}
      renderCard={(card) => <Suspense fallback={<TabLoader label="Armando tu figurita…" />}><PlayerCard heading="Tu figurita" card={myPlayerCardModel(card)} /></Suspense>} /></Suspense>
  }
  if (adminRoute) {
    const exit = () => { window.location.hash = '' }
    if (adminAccess?.userId !== userId) return <main className="app-shell"><TabLoader label="Verificando acceso…" /></main>
    if (!canOpenAdmin) return <main className="app-shell"><section className="panel"><p role="alert">No tenés permiso para acceder a esta sección.</p><button type="button" onClick={exit}>Volver</button></section></main>
    return <Suspense fallback={<main className="app-shell"><TabLoader label="Abriendo administración…" /></main>}><AdminPage key={userId} onExit={exit} /></Suspense>
  }
  return <AuthenticatedApp key={userId} userId={userId} themePreference={themePreference} changeThemePreference={changeThemePreference} planGuestMatch={planGuestMatch} onFirstRosterSaved={onFirstRosterSaved} isAccountCurrent={isAccountCurrent} canOpenAdmin={canOpenAdmin}
    initialMessage={importSettled?.userId === userId ? importSettled.message : null} canOpenMyCard={myCards?.userId === userId && myCards.count > 0} />
}

type GuestSession = { onLogin: () => void; onExit: () => void }

function AuthenticatedApp({ userId, themePreference, changeThemePreference, planGuestMatch, onFirstRosterSaved, isAccountCurrent, canOpenAdmin, guest, initialMessage, canOpenMyCard = false }: {
  /** Set in guest mode: value actions open the login prompt instead of reaching the server. */
  guest?: GuestSession
  initialMessage?: string | null
  canOpenAdmin: boolean
  canOpenMyCard?: boolean
  onFirstRosterSaved?: () => void
  isAccountCurrent: () => boolean
  planGuestMatch: AppGuestMatchPlanner
  userId: string
  themePreference: ThemePreference
  changeThemePreference: (preference: ThemePreference) => void
}) {
  const installPrompt = useInstallPrompt(userId)
  const [tab, setTab] = useState<Tab>('match')
  const transitionTab = useCallback((next: Tab) => viewTransition(() => setTab(next)), [])
  const navigateTab = useTabHistory(tab, transitionTab, isTab, 'match')
  const { confirm, confirmSheet } = useConfirm()
  const [rosterLoading, setRosterLoading] = useState(true)
  const [rosterId, setRosterId] = useState<string | null>(null)
  const [rosters, setRosters] = useState<RosterSummary[]>([])
  const [needsRosterSetup, setNeedsRosterSetup] = useState(false)
  const [startupAttempt, setStartupAttempt] = useState(0)
  const [rosterSaving, setRosterSaving] = useState(false)
  const [rosterSwitchTarget, setRosterSwitchTarget] = useState<string | null>(null)
  const preferenceWrites = useRef(Promise.resolve())
  const [rosterRole, setRosterRole] = useState<RosterRole | null>(null)
  const [roleRevision, setRoleRevision] = useState(0)
  const [proposalCatalog, setProposalCatalog] = useState<ProposalPlayer[]>([])
  const [accessOpen, setAccessOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [accessRevision, setAccessRevision] = useState(0)
  const [accessEntries, setAccessEntries] = useState<RosterAccessEntry[]>([])
  const [accessLoading, setAccessLoading] = useState(false)
  const [accessLoadError, setAccessLoadError] = useState<string | null>(null)
  const [accessActionError, setAccessActionError] = useState<string | null>(null)
  const [inviting, setInviting] = useState(false)
  const [actionUserId, setActionUserId] = useState<string | null>(null)
  const accessButton = useRef<HTMLButtonElement>(null)
  const accessOperation = useRef(false)
  const activeRoster = useRef<string | null>(null)
  const rosterGeneration = useRef(0)
  const [players, setPlayers] = useState<Player[]>([])
  const [latestOffsets, setLatestOffsets] = useState(new Map<string, number>())
  const [chemistryPairs, setChemistryPairs] = useState<ChemistryPair[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [fixedAssignments, setFixedAssignments] = useState<TeamAssignments>(noTeamAssignments)
  const [assignmentError, setAssignmentError] = useState<string | null>(null)
  const [guests, setGuests] = useState<MatchGuest[]>([])
  const [guestProposal, setGuestProposal] = useState<GuestMatchProposal | null>(null)
  const [teamSwapOpen, setTeamSwapOpen] = useState(false)
  const [previewPlayer, setPreviewPlayer] = useState<Player | null>(null)
  const callupRef = useRef<HTMLDivElement>(null)
  const versusRef = useRef<HTMLElement>(null)
  const [matchDetails, setMatchDetails] = useState<MatchDetails>(emptyMatchDetails)
  const [proposal, setProposal] = useState<MatchProposal | null>(null)
  const [balancedProposal, setBalancedProposal] = useState<MatchProposal | null>(null)
  const [customMode, setCustomMode] = useState(false)
  const [manualSelection, setManualSelection] = useState<{ playerId: string; team: 'teamOne' | 'teamTwo' } | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [historyHasMore, setHistoryHasMore] = useState(false)
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false)
  const [draft, setDraft] = useState(blankDraft)
  const [editorOpen, setEditorOpen] = useState(false)
  const [assessmentOpen, setAssessmentOpen] = useState(false)
  const [listImportOpen, setListImportOpen] = useState(false)
  const [listImportText, setListImportText] = useState<string | undefined>(undefined)
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null)
  const [pendingResult, setPendingResult] = useState<RecordedResult | null>(null)
  const [editingHistory, setEditingHistory] = useState<HistoryEntry | null>(null)
  const [historySubstitutionDrafts, setHistorySubstitutionDrafts] = useState<ReadonlyMap<string, string>>(new Map())
  const [historyResult, setHistoryResult] = useState<RecordedResult>('draw')
  const [goalDifference, setGoalDifference] = useState('')
  const [performanceRatings, setPerformanceRatings] = useState<Map<string, PerformanceRating>>(new Map())
  const [goalDrafts, setGoalDrafts] = useState<ReadonlyMap<string, string>>(new Map())
  const [detailPlayer, setDetailPlayer] = useState<Player | null>(null)
  const [playerMatchHistory, setPlayerMatchHistory] = useState<PlayerMatchHistoryEntry[]>([])
  const [playerHistoryLoading, setPlayerHistoryLoading] = useState(false)
  const [playerHistoryError, setPlayerHistoryError] = useState<string | null>(null)
  const detailRequest = useRef(0)
  const [ratingInfoOpen, setRatingInfoOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [undo, setUndo] = useState<{ message: string; onUndo: () => void } | null>(null)
  const [contactQueue, setContactQueue] = useState<ContactQueue | null>(null)
  const [startupIntent] = useState(() => parseStartupIntent(window.location.search))
  const startupPending = useRef(Object.keys(startupIntent).length > 0)
  const [message, setMessage] = useState<string | null>(() => initialMessage ?? (supabase ? null : 'Modo demo: sin login, los cambios quedan sólo en este navegador.'))
  const [loginGate, setLoginGate] = useState<LoginReason | null>(null)

  const canManageRatings = rosterRole === 'owner' || rosterRole === 'technical'

  const discardProposal = useCallback(() => {
    setGuestProposal(null); setProposal(null); setBalancedProposal(null)
    setCustomMode(false); setManualSelection(null); setTeamSwapOpen(false); setPendingResult(null)
    setGoalDifference(''); setPerformanceRatings(new Map()); setGoalDrafts(new Map())
  }, [])
  const closePlayerDetail = useCallback(() => {
    detailRequest.current += 1
    setDetailPlayer(null); setPlayerMatchHistory([]); setPlayerHistoryError(null); setPlayerHistoryLoading(false)
  }, [])
  const clearRosterScope = useCallback(() => {
    rosterGeneration.current += 1
    discardProposal()
    closePlayerDetail()
    setSelected(new Set()); setGuests([]); setRosterRole(null); setProposalCatalog([])
    setPlayers([]); setLatestOffsets(new Map()); setChemistryPairs([]); setHistory([]); setHistoryHasMore(false)
    setHistoryLoadingMore(false); setEditorOpen(false); setEditingPlayer(null); setDraft(blankDraft)
    setFixedAssignments(noTeamAssignments); setAssignmentError(null)
    setRosterSwitchTarget(null); setRosterLoading(true); setAccessOpen(false); setAccessEntries([]); setAccessLoadError(null); setAccessActionError(null)
    setEditingHistory(null); setHistorySubstitutionDrafts(new Map()); setRatingInfoOpen(false); setTab('match'); setSaving(false); setUndo(null)
  }, [closePlayerDetail, discardProposal])

  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => setMessage(null), 5000)
    return () => window.clearTimeout(timeout)
  }, [message])

  useEffect(() => {
    if (!undo) return
    const timeout = window.setTimeout(() => setUndo(null), 5000)
    return () => window.clearTimeout(timeout)
  }, [undo])

  useEffect(() => {
    const db = guest ? null : supabase
    if (!userId) return
    let live = true
    const initializeRoster = async () => {
      setRosterLoading(true)
      try {
        const user = db ? await retry(async () => {
          const { data, error } = await db.auth.getUser()
          if (error) throw error
          return data.user
        }, rosterLoadRetry) : { id: userId }
        if (!live) return
        if (!user || user.id !== userId) { setRosterLoading(false); return }
        const deps: StartupDeps = {
          // Accepting an invitation is a write that may have applied despite a network failure, so it runs once.
          acceptInvitation: acceptRosterInvitation,
          loadAccessibleRosters: () => retry(loadAccessibleRosters, rosterLoadRetry),
          loadActiveRosterId: () => retry(() => loadActiveRosterId(user.id), rosterLoadRetry),
          saveActiveRosterId: (id) => saveActiveRosterId(user.id, id),
          findExistingRosterId: () => retry(() => findExistingRosterId(user.id), rosterLoadRetry),
        }
        const token = readInviteToken(window.location.search, browserStorage())
        let startup: StartupRoster
        try {
          startup = await resolveStartupRoster(token, deps)
        } catch (error) {
          // A used or expired invitation must not lock the account out of its other rosters.
          if (!token || !live) throw error
          if (live) setMessage(error instanceof Error ? error.message : 'No se pudo aceptar la invitación.')
          startup = await resolveStartupRoster(null, deps)
        } finally {
          if (token && live && isAccountCurrent()) { clearPendingInvite(browserStorage()); window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash) }
        }
        if (live && isAccountCurrent()) {
          activeRoster.current = startup.rosterId
          setRosters(startup.rosters)
          setRosterId(startup.rosterId)
          setNeedsRosterSetup(startup.rosterId === null)
          if (startup.joined) setMessage('Te sumaste al plantel compartido.')
        }
      } catch (error) { if (live) setMessage(error instanceof Error ? error.message : 'No se pudo cargar tu plantel.') }
      finally { if (live && !activeRoster.current) setRosterLoading(false) }
    }
    void initializeRoster()
    return () => { live = false; rosterGeneration.current += 1; detailRequest.current += 1 }
  }, [userId, startupAttempt, isAccountCurrent])

  useEffect(() => {
    if (!userId || !rosterId) return
    let live = true
    const generation = rosterGeneration.current
    const isCurrent = () => live && generation === rosterGeneration.current
    const load = async () => {
      setRosterLoading(true)
      try {
        const scope = await retry(() => loadRosterForRole(
          () => getRosterRole(rosterId),
          () => Promise.all([loadPlayers(rosterId), loadHistory(rosterId), loadLatestPlayerOffsets(rosterId), loadChemistryHistory(rosterId)]),
          () => loadProposalCatalog(rosterId),
        ), rosterLoadRetry)
        if (!isCurrent()) return
        setRosterRole(scope.role)
        if (scope.role === 'player') setProposalCatalog(scope.catalog)
        else {
          const [loadedPlayers, loadedHistory, loadedOffsets, loadedChemistry] = scope.data
          setPlayers(loadedPlayers); setLatestOffsets(loadedOffsets); setChemistryPairs(chemistryPairsFromHistory(loadedChemistry)); setHistory(loadedHistory.entries); setHistoryHasMore(loadedHistory.hasMore)
        }
      } catch (error) { if (isCurrent()) setMessage(error instanceof Error ? error.message : 'No se pudo cargar tu plantel.') }
      finally { if (isCurrent()) setRosterLoading(false) }
    }
    void load()
    return () => { live = false }
  }, [rosterId, roleRevision, userId])

  useEffect(() => {
    if (!rosterId || !rosterRole) return
    let live = true
    let checking = false
    const invalidateRole = () => {
      clearRosterScope()
      setRoleRevision((revision) => revision + 1)
    }
    const recheck = async () => {
      if (document.visibilityState === 'hidden' || checking) return
      const generation = rosterGeneration.current
      const isCurrent = () => live && activeRoster.current === rosterId && rosterGeneration.current === generation
      checking = true
      try {
        const latest = await getRosterRole(rosterId)
        if (isCurrent() && latest !== rosterRole) invalidateRole()
      } catch {
        if (isCurrent()) invalidateRole()
      } finally { checking = false }
    }
    window.addEventListener('focus', recheck)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      live = false
      window.removeEventListener('focus', recheck)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [rosterId, rosterRole, clearRosterScope])

  const active = players.filter((player) => !player.archived)
  const selectedPlayers = players.filter((player) => selected.has(player.id) && !player.archived)
  const assignments = fixedAssignments
  const selectedGuests = guests.filter((guest) => selected.has(guest.id))
  const match = guestProposal ?? proposal
  // The home-screen badge marks a built match whose result is not saved yet; saving, discarding, switching roster and signing out all drop the proposal or unmount this component.
  const matchPending = match !== null
  useEffect(() => { void syncAppBadge(matchPending) }, [matchPending])
  useEffect(() => () => { void syncAppBadge(false) }, [])
  const officialProposal = canManageRatings && canRecordMatchProposal(match) ? match : null
  // A mixed (roster + guest) proposal is recordable but never "official" for rating displays and explanations.
  const recordableMatch = canManageRatings ? guestProposal ?? officialProposal : null
  const rosterName = rosters.find(({ id }) => id === rosterId)?.name
  const callupGroups = groupCallupPlayers(active)
  useWakeLock(tab === 'match' && Boolean(match))
  // Launch intents (shortcuts, Web Share Target): drop the params right away, apply the intent once the roster role is known.
  useEffect(() => {
    if (!startupPending.current) return
    window.history.replaceState(window.history.state, '', window.location.pathname + stripStartupParams(window.location.search) + window.location.hash)
  }, [])
  useEffect(() => {
    if (!startupPending.current || rosterLoading || !rosterRole) return
    startupPending.current = false
    const plan = resolveStartupIntent(startupIntent, { canManage: canManageRatings, hasRecordableMatch: Boolean(recordableMatch), players: active })
    if (plan.tab) navigateTab(plan.tab)
    if (plan.importText) { setListImportText(plan.importText); setListImportOpen(true) }
    // Starting a result needs the winner, so the sheet opens from the result buttons; point the user there.
    if (plan.openResult) setMessage('Tocá quién ganó para cargar el resultado.')
    else if (plan.toast) setMessage(plan.toast)
  })
  useDelegatedLongPress(callupRef, {
    enabled: canManageRatings && tab === 'match',
    resolve: (target) => {
      const chip = target.closest('.player-chip')
      const group = chip?.closest('.callup-group')
      if (!chip || !group || !chip.parentElement || !group.parentElement) return null
      return callupGroups[[...group.parentElement.children].indexOf(group)]?.entries[[...chip.parentElement.children].indexOf(chip)]?.player.id ?? null
    },
    onLongPress: (id) => { haptic('tick'); setPreviewPlayer(players.find((player) => player.id === id) ?? null) },
    onContextMenu: (id) => setPreviewPlayer(players.find((player) => player.id === id) ?? null),
  })
  const mean = (team: Team) => team.operationalRating / team.players.length
  const updateAssignment = (playerId: string, team: DraftTeam | undefined) => {
    if (!canManageRatings || !active.some(({ id }) => id === playerId)) return
    if (team) setSelected((current) => new Set(current).add(playerId))
    setFixedAssignments((current) => {
      const next = new Map(current)
      if (team) next.set(playerId, team)
      else next.delete(playerId)
      return next
    })
    setAssignmentError(null)
    setManualSelection(null)
  }
  const toggleCallup = (id: string) => {
    if (assignments.has(id)) { setMessage('Quitá la asignación antes de sacar al jugador de la convocatoria.'); return }
    setAssignmentError(null)
    haptic('tick')
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
    discardProposal()
  }
  const addGuest = (name: string) => {
    if (!canManageRatings) return
    const next = addMatchGuest(guests, name)
    if (next === guests) return
    setGuests(next)
    toggleCallup(next[next.length - 1]!.id)
  }
  const removeGuest = (id: MatchGuest['id']) => {
    setGuests((current) => current.filter((guest) => guest.id !== id))
    if (selected.has(id)) toggleCallup(id)
  }
  const selectRoster = (nextRosterId: string) => {
    if (!isAccountCurrent() || nextRosterId === activeRoster.current) return
    clearRosterScope()
    activeRoster.current = nextRosterId
    setRosterLoading(true)
    setRosterId(nextRosterId)
    // Persist switches in request order, even if loading a roster finishes before its preference write.
    preferenceWrites.current = preferenceWrites.current.then(async () => {
      if (!isAccountCurrent()) return
      try { await saveActiveRosterId(userId, nextRosterId) }
      catch {
        if (isAccountCurrent() && activeRoster.current === nextRosterId)
          setMessage('No pudimos recordar este plantel para tu próximo ingreso.')
      }
    })
  }

  const requestRosterSelect = (id: string) => {
    if (id === activeRoster.current) return
    if (rosterRole === 'player' || selected.size > 0 || guests.length > 0 || match || assignments.size > 0 || editorOpen || pendingResult || editingHistory) setRosterSwitchTarget(id)
    else selectRoster(id)
  }

  const saveNewRoster = async (name: string) => {
    const first = needsRosterSetup && !rosterId
    if (!isAccountCurrent() || (!first && rosterRole !== 'owner')) return
    const generation = rosterGeneration.current
    const isCurrent = () => isAccountCurrent() && generation === rosterGeneration.current
    setRosterSaving(true)
    try {
      // Recheck before the first insert, including after an ambiguous earlier response.
      if (first && await retry(() => findExistingRosterId(userId), rosterLoadRetry)) {
        if (!isCurrent()) return
        setNeedsRosterSetup(false)
        setRosterLoading(true)
        setStartupAttempt((attempt) => attempt + 1)
        return
      }
      if (!isCurrent()) return
      const roster = await createRoster(userId, name)
      if (!isCurrent()) return
      setRosters((current) => [...current, roster])
      setNeedsRosterSetup(false)
      setMessage(`“${roster.name}” está listo para cargar jugadores.`)
      if (first) {
        selectRoster(roster.id)
        installPrompt.remindAfterMilestone({ kind: 'first-roster-saved' })
        onFirstRosterSaved?.()
      } else requestRosterSelect(roster.id)
    } finally { setRosterSaving(false) }
  }

  const saveRosterName = async (name: string) => {
    if (!userId || !rosterId || rosterRole !== 'owner' || !isAccountCurrent()) return
    const generation = rosterGeneration.current
    setRosterSaving(true)
    try {
      const roster = await renameRoster(rosterId, userId, name)
      if (!isAccountCurrent() || generation !== rosterGeneration.current || activeRoster.current !== rosterId) return
      setRosters((current) => current.map((entry) => entry.id === roster.id ? roster : entry))
      setMessage('Nombre del plantel actualizado.')
    } finally { setRosterSaving(false) }
  }
  const makeTeams = () => {
    if (!canManageRatings) return
    const chemistry = chemistryScores(chemistryPairs)
    try {
      if (selectedGuests.length) {
        const next = createGuestMatchProposal(selectedPlayers, selectedGuests, (roster, guests) => planGuestMatch(roster, guests, chemistry, assignments))
        viewTransition(() => { discardProposal(); setGuestProposal(next) })
      } else {
        const next = createMatchProposal(selectedPlayers, chemistry, chemistryScores(chemistryPairs, { sufficientEvidenceOnly: true }), assignments)
        viewTransition(() => { discardProposal(); setProposal(next); setBalancedProposal(next) })
      }
      haptic('success')
      setAssignmentError(null)
    } catch (error) {
      if (error instanceof TeamAssignmentError) setAssignmentError(error.message)
      else setMessage(error instanceof Error ? error.message : 'No se pudo armar el partido.')
    }
  }
  const shareProposal = () => {
    if (!match) return
    const display = officialProposal ?? projectDraftShare(match)
    void shareMatch(display.teamOne, display.teamTwo, {
      rosterName,
      latestOffsets: officialProposal ? latestOffsets : undefined,
      unassigned: officialProposal ? undefined : display.unassigned,
      header: formatMatchHeader(matchDetails),
    }).catch(() => setMessage('No se pudo compartir el partido.'))
  }
  const shareImage = async () => {
    if (!match) return
    const display = officialProposal ?? projectDraftShare(match)
    try {
      const blob = await renderTeamsImage({
        appName: 'Fulbo Parejo',
        title: formatMatchShareTitle(rosterName),
        gap: officialProposal?.balanceGap,
        teams: [
          { label: display.teamOne.name, players: display.teamOne.players.map(formatSharedPlayerName), accent: '#ffb36e' },
          { label: display.teamTwo.name, players: display.teamTwo.players.map(formatSharedPlayerName), accent: '#9dc4ff' },
        ],
        unassigned: display.unassigned ? formatSharedPlayerName(display.unassigned) : undefined,
      })
      if (!blob) { setMessage('No se pudo armar la imagen.'); return }
      if (await shareTeamsImage(blob, formatMatchShareText(display.teamOne, display.teamTwo, display.unassigned)) === 'downloaded') setMessage('Imagen de los equipos descargada.')
    } catch { setMessage('No se pudo compartir la imagen.') }
  }
  const swapDirectly = (oneId: string, twoId: string) => {
    if (!proposal) return
    const next = swapDraftPlayers(proposal, oneId, twoId, assignments)
    if (next) { setProposal(next); haptic('tick') }
  }
  // One swap for every path (dialog, custom mode, drag and drop): guest matches swap by hand, the rest through the domain.
  const swapPair = (oneId: string, twoId: string) => {
    if (guestProposal) {
      const first = guestProposal.teamOne.players.find((player) => player.id === oneId)
      const second = guestProposal.teamTwo.players.find((player) => player.id === twoId)
      if (!first || !second) return false
      setGuestProposal({
        ...guestProposal,
        teamOne: { ...guestProposal.teamOne, players: guestProposal.teamOne.players.map((player) => player.id === oneId ? second : player) },
        teamTwo: { ...guestProposal.teamTwo, players: guestProposal.teamTwo.players.map((player) => player.id === twoId ? first : player) },
      })
      haptic('tick')
      return true
    }
    swapDirectly(oneId, twoId)
    return true
  }
  const selectManualPlayer = (playerId: string, team: 'teamOne' | 'teamTwo') => {
    if (assignments.has(playerId) || (manualSelection && assignments.has(manualSelection.playerId))) return
    if (!manualSelection) { setManualSelection({ playerId, team }); setMessage('Modo custom: elegí un jugador del otro equipo para intercambiar.'); return }
    if (manualSelection.team === team) { setManualSelection({ playerId, team }); setMessage('Elegí ahora un jugador del otro equipo.'); return }
    const oneId = team === 'teamOne' ? playerId : manualSelection.playerId
    const twoId = team === 'teamTwo' ? playerId : manualSelection.playerId
    if (!swapPair(oneId, twoId)) return
    setManualSelection(null)
  }
  const dropSwap = (from: DragItem, to: DragItem) => {
    const oneId = from.team === 'teamOne' ? from.id : to.id
    const twoId = from.team === 'teamTwo' ? from.id : to.id
    if (!swapPair(oneId, twoId)) return
    const names = [...(match?.teamOne.players ?? []), ...(match?.teamTwo.players ?? [])]
    const name = (id: string) => names.find((player) => player.id === id)?.name ?? ''
    setManualSelection(null)
    setMessage(`🔄 ${name(from.id)} cambió por ${name(to.id)}.`)
  }
  useDragSwap(versusRef, { enabled: canManageRatings && Boolean(match), isLocked: (item) => assignments.has(item.id), onSwap: dropSwap })
  const swapComparable = (playerId: string, source: 'teamOne' | 'teamTwo') => {
    if (!canManageRatings || assignments.has(playerId)) return
    if (guestProposal) { selectManualPlayer(playerId, source); return }
    if (!proposal) return
    if (customMode) { selectManualPlayer(playerId, source); return }
    const origin = source === 'teamOne' ? proposal.teamOne : proposal.teamTwo
    const destination = source === 'teamOne' ? proposal.teamTwo : proposal.teamOne
    const player = origin.players.find((entry) => entry.id === playerId)
    if (!player) return
    const counterpart = findComparableSwap(player, destination.players, assignments)
    if (!counterpart) { setMessage(`No hay un cambio compatible para ${player.name}.`); return }
    swapDirectly(source === 'teamOne' ? player.id : counterpart.id, source === 'teamTwo' ? player.id : counterpart.id)
    setMessage(`🔄 ${player.name} cambió por ${counterpart.name}.`)
  }
  const rosterMean = active.length ? active.reduce((sum, player) => sum + player.learnedRating, 0) / active.length : 50
  const openPlayerEditor = (player?: Player) => {
    if (!canManageRatings) return
    setEditingPlayer(player ?? null)
    setDraft(player ? { ...blankDraft, name: player.name, baseRating: String(player.baseRating), preferredPosition: player.preferredPosition ?? '', secondaryPosition: player.secondaryPosition ?? '', icon: player.icon, color: player.color } : { ...blankDraft, baseRating: String(Math.round(rosterMean)), icon: playerIcons[Math.floor(Math.random() * playerIcons.length)]! })
    setEditorOpen(true)
  }
  const openContactEditor = (queue: ContactQueue) => {
    if (!canManageRatings) return
    setContactQueue(queue)
    setEditingPlayer(null)
    setDraft({ ...blankDraft, name: currentContact(queue) ?? '', baseRating: String(Math.round(rosterMean)), icon: playerIcons[Math.floor(Math.random() * playerIcons.length)]! })
    setEditorOpen(true)
  }
  const importContacts = (names: string[]) => {
    const queue = createContactQueue(names)
    if (queue) openContactEditor(queue)
  }
  const nextContact = () => {
    const next = contactQueue ? advanceContactQueue(contactQueue) : null
    if (next) openContactEditor(next)
    else { setContactQueue(null); setEditorOpen(false) }
  }
  const finishContactQueue = () => { setContactQueue(null); setEditorOpen(false); setEditingPlayer(null); setDraft(blankDraft) }
  const openResultEditor = (result: RecordedResult) => {
    if (!recordableMatch) return
    if (guest) { setLoginGate('result'); return }
    setPerformanceRatings(new Map([...recordableMatch.teamOne.players, ...recordableMatch.teamTwo.players].filter((player) => !('kind' in player) || player.kind === 'roster').map((player) => [player.id, 0] as const)))
    setGoalDrafts(new Map())
    setPendingResult(result)
  }
  const closeResultEditor = () => { setPendingResult(null); setGoalDifference(''); setPerformanceRatings(new Map()); setGoalDrafts(new Map()) }
  const openHistoryEditor = (entry: HistoryEntry) => {
    setEditingHistory(entry)
    setHistorySubstitutionDrafts(new Map())
    setHistoryResult(entry.outcome === 'team_one' ? 'teamOne' : entry.outcome === 'team_two' ? 'teamTwo' : 'draw')
    setGoalDifference(entry.goalDifference === null ? '' : String(entry.goalDifference))
    setPerformanceRatings(new Map(entry.playerOffsets.map(({ playerId, performanceRating }) => [playerId, performanceRating] as const)))
    setGoalDrafts(new Map())
  }
  const closeHistoryEditor = () => { setEditingHistory(null); setHistorySubstitutionDrafts(new Map()); setGoalDifference(''); setPerformanceRatings(new Map()); setGoalDrafts(new Map()) }
  const setPlayerPerformance = (playerId: string, rating: PerformanceRating) => setPerformanceRatings((current) => new Map(current).set(playerId, rating))
  const setPlayerGoals = (playerId: string, value: string) => setGoalDrafts((current) => new Map(current).set(playerId, value))
  const setHistorySubstitution = (outgoingPlayerId: string, incomingPlayerId: string) => {
    setHistorySubstitutionDrafts((current) => new Map(current).set(outgoingPlayerId, incomingPlayerId))
    setPerformanceRatings((current) => current.has(incomingPlayerId) ? current : new Map(current).set(incomingPlayerId, 0))
    const originalPlayer = editingHistory?.playerOffsets.some(({ playerId }) => playerId === incomingPlayerId)
    if (!originalPlayer) setGoalDrafts((current) => current.has(incomingPlayerId) ? current : new Map(current).set(incomingPlayerId, ""))
  }
  const loadMoreHistory = async () => {
    if (!canManageRatings || !rosterId || historyLoadingMore || !historyHasMore) return
    const generation = rosterGeneration.current
    setHistoryLoadingMore(true)
    try {
      const page = await loadHistory(rosterId, history.length)
      if (generation !== rosterGeneration.current) return
      setHistory((current) => [...current, ...page.entries.filter((entry) => !current.some((currentEntry) => currentEntry.id === entry.id))])
      setHistoryHasMore(page.hasMore)
    } catch (error) { if (generation === rosterGeneration.current) setMessage(error instanceof Error ? error.message : 'No se pudieron cargar los partidos anteriores.') }
    finally { if (generation === rosterGeneration.current) setHistoryLoadingMore(false) }
  }
  const openPlayerDetail = async (player: Player) => {
    if (!rosterId || !canManageRatings) return
    const request = ++detailRequest.current
    setDetailPlayer(player); setPlayerMatchHistory([]); setPlayerHistoryError(null); setPlayerHistoryLoading(true)
    try {
      const entries = await loadPlayerMatchHistory(rosterId, player.id)
      if (request === detailRequest.current) setPlayerMatchHistory(entries)
    } catch (error) {
      if (request === detailRequest.current) setPlayerHistoryError(error instanceof Error ? error.message : 'No se pudieron cargar los partidos.')
    } finally {
      if (request === detailRequest.current) setPlayerHistoryLoading(false)
    }
  }
  const savePlayer = async (event: React.FormEvent) => {
    event.preventDefault(); if (!canManageRatings || !rosterId || !draft.name.trim()) return
    const scale = RATING_SCALE
    const ratingOf = (id: string) => active.find((player) => player.id === id)?.learnedRating
    const prior = editingPlayer ? null : resolvePrior({
      mode: draft.priorMode, value: parseInitialRating(draft.baseRating), confidence: draft.confidence,
      above: draft.anchorAbove ? ratingOf(draft.anchorAbove) : undefined, below: draft.anchorBelow ? ratingOf(draft.anchorBelow) : undefined, votes: draft.votes.map(Number),
    }, rosterMean, scale)
    const rating = editingPlayer ? parseInitialRating(draft.baseRating) : prior?.mean ?? null
    if (rating === null) { setMessage(editingPlayer || draft.priorMode === 'number' ? `Ingresá una media inicial entre ${RATING_MIN} y ${RATING_SCALE}.` : 'Completá la comparación o los votos para calcular la media inicial.'); return }
    const generation = rosterGeneration.current
    setSaving(true)
    try {
      const attributes = { name: draft.name, preferredPosition: (draft.preferredPosition || undefined) as Position | undefined, icon: draft.icon, color: draft.color }
      const secondaryPosition = (draft.secondaryPosition || undefined) as Position | undefined
      const baseChange = editingPlayer ? requestedBaseRating(rating, editingPlayer.baseRating) : null
      const player = editingPlayer
        ? await updatePlayer(editingPlayer.id, {
          ...attributes,
          secondaryPosition: secondaryPosition === editingPlayer.secondaryPosition ? undefined : secondaryPosition ?? null,
          baseRating: baseChange,
        })
        : await createPlayer(rosterId, { ...attributes, secondaryPosition, baseRating: rating, learnedRating: rating, eloSeed: rating, priorSd: prior!.sd, ratingSd: prior!.sd })
      if (generation !== rosterGeneration.current) return
      setPlayers((current) => editingPlayer ? current.map((entry) => entry.id === player.id ? player : entry) : [...current, player])
      discardProposal(); setEditorOpen(false); setEditingPlayer(null); setDraft(blankDraft)
      if (!editingPlayer && contactQueue) nextContact()
      if (baseChange !== null) setMessage('Media inicial actualizada. Se conservó el aprendizaje.')
    } catch (error) { if (generation === rosterGeneration.current) setMessage(error instanceof Error ? error.message : 'No se pudo guardar el jugador.') }
    finally { if (generation === rosterGeneration.current) setSaving(false) }
  }
  const applyCallupList = async (plan: ApplyPlan, options: ListApplyOptions): Promise<CreateOutcome> => {
    if (!canManageRatings || !rosterId) throw new Error('No podés editar la convocatoria de este plantel.')
    const generation = rosterGeneration.current
    const scale = RATING_SCALE
    setSaving(true)
    try {
      const outcome = await createListedPlayers(plan.creates, { rating: options.rating, confidence: options.confidence, scale, rosterSize: players.length }, (player) => createPlayer(rosterId, player))
      if (generation !== rosterGeneration.current) { setListImportOpen(false); return outcome }
      const created = [...outcome.created.values()]
      if (created.length) setPlayers((current) => [...current, ...created])
      if (outcome.failed.size) return outcome
      let nextGuests = guests
      const guestIds: string[] = []
      for (const { name } of plan.guests) {
        const next = addMatchGuest(nextGuests, name)
        if (next !== nextGuests) { guestIds.push(next[next.length - 1]!.id); nextGuests = next }
      }
      const listed = [...plan.playerIds, ...created.map(({ id }) => id), ...guestIds]
      setGuests(nextGuests)
      setSelected((current) => nextCallupSelection({ current, keep: new Set(assignments.keys()), listed, replace: options.replace }))
      setAssignmentError(null); discardProposal(); setListImportOpen(false)
      setMessage(`📋 Convocatoria armada desde la lista: ${listed.length} convocados${created.length ? `, ${created.length} ${created.length === 1 ? 'jugador nuevo' : 'jugadores nuevos'} en el plantel` : ''}.`)
      return outcome
    } finally { if (generation === rosterGeneration.current) setSaving(false) }
  }
  const resetLearning = async (player: Player) => {
    if (!canManageRatings || saving || !await confirm({ title: `¿Reiniciar la media aprendida de ${player.name}?`, description: 'Se conservarán los partidos.', confirmLabel: 'Reiniciar media', destructive: true })) return
    const generation = rosterGeneration.current
    setSaving(true)
    try {
      const updated = await resetPlayerLearning(player.id)
      if (generation !== rosterGeneration.current) return
      setPlayers((current) => current.map((entry) => entry.id === updated.id ? updated : entry))
      discardProposal()
      setMessage('Media aprendida reiniciada. Se conservaron los partidos.')
    } catch (error) { if (generation === rosterGeneration.current) setMessage(error instanceof Error ? error.message : 'No se pudo reiniciar la media aprendida.') }
    finally { if (generation === rosterGeneration.current) setSaving(false) }
  }
  const archive = async (player: Player) => {
    if (!canManageRatings) return
    const generation = rosterGeneration.current
    // Optimistic: the row leaves the squad right away and comes back with an error toast if the save fails.
    const setPlayerArchived = (archived: boolean) => setPlayers((current) => current.map((entry) => entry.id === player.id ? { ...entry, archived } : entry))
    setPlayerArchived(true)
    try {
      await setArchived(player.id, true)
      if (generation !== rosterGeneration.current) return
      setUndo({ message: `${player.name} archivado.`, onUndo: () => void restorePlayer(player.id) })
      setSelected((current) => { const next = new Set(current); next.delete(player.id); return next })
      setFixedAssignments((current) => { const next = new Map(current); next.delete(player.id); return next })
      setAssignmentError(null)
      discardProposal()
    } catch (error) {
      if (generation !== rosterGeneration.current) return
      setPlayerArchived(false)
      setMessage(error instanceof Error ? error.message : 'No se pudo archivar el jugador.')
    }
  }
  const refreshMatchData = async (id: string, generation: number) => {
    if (generation !== rosterGeneration.current) return false
    const [updatedPlayers, updatedHistory, updatedOffsets, updatedChemistry] = await Promise.all([
      loadPlayers(id), loadHistory(id), loadLatestPlayerOffsets(id), loadChemistryHistory(id),
    ])
    if (generation !== rosterGeneration.current) return false
    setPlayers(updatedPlayers); setHistory(updatedHistory.entries); setHistoryHasMore(updatedHistory.hasMore)
    setLatestOffsets(updatedOffsets); setChemistryPairs(chemistryPairsFromHistory(updatedChemistry)); discardProposal()
    return true
  }
  const refreshRoster = async () => {
    if (!rosterId) return
    const id = rosterId, generation = rosterGeneration.current
    try {
      const [updatedPlayers, updatedHistory, updatedOffsets, updatedChemistry] = await Promise.all([
        loadPlayers(id), loadHistory(id), loadLatestPlayerOffsets(id), loadChemistryHistory(id),
      ])
      if (generation !== rosterGeneration.current) return
      setPlayers(updatedPlayers); setHistory(updatedHistory.entries); setHistoryHasMore(updatedHistory.hasMore)
      setLatestOffsets(updatedOffsets); setChemistryPairs(chemistryPairsFromHistory(updatedChemistry))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo actualizar.')
    }
  }
  const record = async (result: RecordedResult) => {
    if (!recordableMatch || !rosterId) return
    const generation = rosterGeneration.current
    setSaving(true)
    try {
      const margin = goalDifference === '' ? undefined : Number(goalDifference)
      if (margin !== undefined && (!Number.isInteger(margin) || margin < 0)) throw new Error('La diferencia de goles debe ser un entero positivo.')
      if (guestProposal) await recordGuestMatch(rosterId, guestProposal, result, margin, performanceRatings, parseGoalDrafts(goalDrafts))
      else if (officialProposal) await recordMatch(rosterId, officialProposal.teamOne, officialProposal.teamTwo, officialProposal.unassigned?.id, result, margin, performanceRatings, parseGoalDrafts(goalDrafts))
      else return
      if (await refreshMatchData(rosterId, generation)) { haptic('success'); setMessage('Resultado guardado y medias actualizadas.') }
    } catch (error) { if (generation === rosterGeneration.current) setMessage(error instanceof Error ? error.message : 'No se pudo registrar el resultado.') }
    finally { if (generation === rosterGeneration.current) setSaving(false) }
  }
  const saveHistoryEdit = async () => {
    if (!canManageRatings || !editingHistory || !rosterId) return
    const generation = rosterGeneration.current
    setSaving(true)
    try {
      const margin = goalDifference === '' ? undefined : Number(goalDifference)
      if (margin !== undefined && (!Number.isInteger(margin) || margin < 0)) throw new Error('La diferencia de goles debe ser un entero positivo.')
      const substitutions = buildSubstitutionDraft(historySubstitutionSlots, historySubstitutionDrafts)
      const ratings = new Map(historySubstitutionSlots.map(({ playerId }) => [historySubstitutionDrafts.get(playerId) ?? playerId, performanceRatings.get(historySubstitutionDrafts.get(playerId) ?? playerId) ?? 0] as const))
      await manageMatchHistory(editingHistory.id, 'edit', historyResult === 'teamOne' ? 'team_one' : historyResult === 'teamTwo' ? 'team_two' : 'draw', margin, ratings, parseGoalDrafts(goalDrafts), substitutions)
      if (await refreshMatchData(rosterId, generation)) { closeHistoryEditor(); setMessage('Partido editado y medias recalculadas.') }
    } catch (error) { if (generation === rosterGeneration.current) setMessage(error instanceof Error ? error.message : 'No se pudo editar el partido.') }
    finally { if (generation === rosterGeneration.current) setSaving(false) }
  }
  const restorePlayer = async (playerId: string) => {
    const generation = rosterGeneration.current
    setUndo(null)
    const setPlayerArchived = (archived: boolean) => setPlayers((current) => current.map((entry) => entry.id === playerId ? { ...entry, archived } : entry))
    setPlayerArchived(false) // optimistic, rolled back below when the save fails
    try {
      await setArchived(playerId, false)
      if (generation !== rosterGeneration.current) return
      discardProposal()
    } catch (error) {
      if (generation !== rosterGeneration.current) return
      setPlayerArchived(true)
      setMessage(error instanceof Error ? error.message : 'No se pudo recuperar al jugador.')
    }
  }
  const deleteHistoryEntry = async (entry: HistoryEntry) => {
    if (!canManageRatings || !rosterId || !await confirm({ title: '¿Borrar este partido?', description: 'Se recalcularán las medias.', confirmLabel: 'Borrar partido', destructive: true })) return
    const generation = rosterGeneration.current
    setSaving(true)
    try {
      await manageMatchHistory(entry.id, 'delete')
      if (await refreshMatchData(rosterId, generation)) setMessage('Partido borrado y medias recalculadas.')
    } catch (error) { if (generation === rosterGeneration.current) setMessage(error instanceof Error ? error.message : 'No se pudo borrar el partido.') }
    finally { if (generation === rosterGeneration.current) setSaving(false) }
  }
  const addGuestPlayers = async (text: string) => {
    if (!rosterId) return 0
    const created = guestPlayersFromNames(parsePlayerNames(text, players.map(({ name }) => name)), players)
    const saved: Player[] = []
    for (const player of created) saved.push(await createPlayer(rosterId, player))
    if (saved.length) { setPlayers((current) => [...current, ...saved]); setMessage(saved.length === 1 ? 'Jugador agregado.' : `${saved.length} jugadores agregados.`) }
    return saved.length
  }
  const loadSampleRoster = async () => {
    if (!rosterId) return
    await browserGuestRepository().replacePlayers(sampleGuestPlayers())
    setPlayers(await loadPlayers(rosterId))
    discardProposal()
  }
  const logout = async () => {
    if (guest) { guest.onExit(); return }
    if (!supabase) { setMessage('Estás en modo demo: no hay sesión que cerrar.'); return }
    setSaving(true)
    try { await signOutAndForgetDevice(); setAccountOpen(false) } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo cerrar sesión.') } finally { setSaving(false) }
  }
  // Deletion errors stay in the dialog; on success the local session is cleared and the landing page returns.
  const deleteAccount = async () => {
    await deleteMyAccount()
    // The account is gone: never leave the dialog open on a failed local sign-out.
    try { await clearLocalSession() } catch { setMessage('Tu cuenta se borró. Cerrá y volvé a abrir la aplicación.') } finally { setAccountOpen(false) }
  }

  useEffect(() => {
    if (!rosterId || !accessOpen || !canManageRosterAccess(rosterRole)) return
    let live = true
    setAccessLoading(true)
    setAccessLoadError(null)
    void listRosterAccess(rosterId)
      .then((entries) => { if (live) setAccessEntries(entries) })
      .catch(() => { if (live) setAccessLoadError('No se pudo consultar quién tiene acceso al plantel.') })
      .finally(() => { if (live) setAccessLoading(false) })
    return () => { live = false }
  }, [rosterId, accessOpen, rosterRole, accessRevision])

  const closeAccess = () => {
    setAccessOpen(false)
    setAccessActionError(null)
    accessButton.current?.focus()
  }
  const invite = async (role: Exclude<RosterRole, 'owner'>) => {
    if (!rosterId || !canInviteRole(rosterRole, role)) return
    await runOnce(accessOperation, async () => {
      const generation = rosterGeneration.current
      setInviting(true); setAccessActionError(null)
      try {
        await generateWhatsAppInvitation(
          () => createRosterInvitation(rosterId, role),
          window.location.origin,
          window.location.pathname,
          (url) => { if (generation === rosterGeneration.current) window.location.assign(url) },
        )
      } catch {
        if (generation === rosterGeneration.current) setAccessActionError('No se pudo crear la invitación.')
      } finally { setInviting(false) }
    })
  }
  const changeAccess = async (entry: RosterAccessEntry, action: 'technical' | 'player' | 'remove' | 'transfer') => {
    if (!rosterId || rosterRole !== 'owner') return
    if (action === 'remove' && !await confirm({ title: `¿Quitar el acceso de ${entry.displayName}?`, confirmLabel: 'Quitar acceso', destructive: true })) return
    if (action === 'transfer' && !await confirm({ title: `¿Transferir la propiedad a ${entry.displayName}?`, description: 'Vas a quedar en el cuerpo técnico.', confirmLabel: 'Transferir propiedad', destructive: true })) return
    await runOnce(accessOperation, async () => {
      const generation = rosterGeneration.current
      setActionUserId(entry.userId); setAccessActionError(null)
      try {
        if (action === 'remove') await removeRosterAccess(rosterId, entry.userId)
        else if (action === 'transfer') await transferRosterOwnership(rosterId, entry.userId)
        else await updateRosterAccessRole(rosterId, entry.userId, action)
        if (generation !== rosterGeneration.current) return
        if (action === 'transfer') {
          clearRosterScope()
          setRoleRevision((revision) => revision + 1)
          setRosters((current) => current.map((roster) => roster.id === rosterId ? { ...roster, ownerId: entry.userId } : roster))
        }
        setAccessRevision((revision) => revision + 1)
      } catch {
        if (generation === rosterGeneration.current) setAccessActionError('No se pudo actualizar el acceso al plantel.')
      } finally { setActionUserId(null) }
    })
  }
  const historySubstitutionSlots: SubstitutionSlot[] = editingHistory?.playerOffsets.flatMap((participant) => participant.team && participant.ordinal !== undefined ? [{ playerId: participant.playerId, team: participant.team, ordinal: participant.ordinal, originalPlayerId: participant.originalPlayerId ?? participant.playerId }] : []) ?? []
  const historyParticipants = editingHistory?.playerOffsets.map((participant) => {
    const playerId = historySubstitutionDrafts.get(participant.playerId) ?? participant.playerId
    return players.find((player) => player.id === playerId) ?? { id: playerId, name: players.find(({ id }) => id === playerId)?.name ?? participant.playerName, icon: '⚽', color: '#879381' }
  }) ?? []
  const manager = canManageRatings

  return <main className="app-shell">
    {undo ? <NoticeToast message={undo.message} action={{ label: 'Deshacer', onAction: undo.onUndo }} onClose={() => setUndo(null)} /> : message && <NoticeToast message={message} onClose={() => setMessage(null)} />}
    <header className="topbar"><div className="topbar-brand"><h1>Fulbo<em>Parejo</em></h1>{rosterId && (rosterRole === 'owner' || rosters.length > 1) ? <RosterSwitcher key={JSON.stringify([rosterId, rosterRole])} currentId={rosterId} rosters={rosters} userId={userId} disabled={saving || rosterLoading || rosterSaving || inviting || Boolean(actionUserId)} onSelect={requestRosterSelect} onCreate={rosterRole === 'owner' ? saveNewRoster : undefined} onCreateRequest={guest ? () => setLoginGate('roster') : undefined} onRename={rosterRole === 'owner' && !guest ? saveRosterName : undefined} /> : null}</div><div className="header-actions">{canOpenMyCard && <a className="admin-dashboard-link my-card-link" href="#/mi-ficha" aria-label="Ver mi ficha" title="Mi ficha"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2.2" /><path d="M5.8 16.2c.7-1.6 1.9-2.4 3.2-2.4s2.5.8 3.2 2.4M14.5 10h4M14.5 13.5h3" /></svg></a>}{canOpenAdmin && <a className="admin-dashboard-link" href="#/admin" aria-label="Abrir tablero de administración" title="Tablero de administración"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></svg></a>}{installPrompt.canOpen && <InstallAppButton onOpen={installPrompt.openManually} />}{manager && <SystemHelpButton onOpen={() => setRatingInfoOpen(true)} />}<ThemeSelector preference={themePreference} onChange={changeThemePreference} />{manager && <button ref={accessButton} type="button" className="invite-button" aria-label="Acceso al plantel" title="Acceso al plantel" aria-haspopup="dialog" disabled={saving} onClick={() => { if (guest) { setLoginGate('share'); return } setAccessLoading(true); setAccessOpen(true) }}>🔗</button>}{guest ? <button className="logout-button" aria-label={guest ? 'Salir del modo prueba' : 'Salir'} title={guest ? 'Salir del modo prueba' : 'Salir'} disabled={saving || inviting || Boolean(actionUserId)} onClick={() => void logout()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4H5v16h9" /><path d="M11 12h9m-3-3 3 3-3 3" /></svg></button> : <button type="button" className="logout-button" aria-label="Cuenta" title="Cuenta" aria-haspopup="dialog" disabled={saving || inviting || Boolean(actionUserId)} onClick={() => setAccountOpen(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg></button>}</div></header>
    {guest && !rosterLoading && <GuestBanner playerCount={active.length} onSave={() => setLoginGate('save')} onExit={guest.onExit} />}
    {installPrompt.open && <InstallPrompt onDismiss={installPrompt.dismiss} />}
    {rosterLoading ? <TabLoader panel label="Cargando tu plantel…" /> :
      rosterRole === 'player' && rosterId ? <GuestMatchTab key={rosterId} rosterId={rosterId} catalog={proposalCatalog} /> :
      !rosterId && needsRosterSetup ? <RosterNameEditor inline title="Tu primer plantel" onSave={saveNewRoster} /> :
      !manager && <section className="panel"><h2>No se pudo abrir el plantel</h2><button type="button" className="save-player" onClick={() => {
        clearRosterScope()
        if (rosterId) setRoleRevision((attempt) => attempt + 1)
        else setStartupAttempt((attempt) => attempt + 1)
      }}>Reintentar</button></section>}
    {manager && <>
    {canManageRatings && tab === 'squad' && <Suspense fallback={<TabLoader />}><SquadTab onRefresh={refreshRoster} activePlayers={active} players={players} latestOffsets={latestOffsets} onCreatePlayer={() => openPlayerEditor()} onImportContacts={importContacts} onOpenPlayerDetail={openPlayerDetail} onEditPlayer={openPlayerEditor} onArchivePlayer={archive} onExport={() => downloadJson(players)} onAssessRatings={() => setAssessmentOpen(true)} /></Suspense>}
    {tab === 'match' && (rosterLoading ? <TabLoader panel label="Cargando tu plantel…" /> : <section className="match-flow">
      {guest && active.length === 0 && <GuestQuickStart saving={saving} onAddNames={addGuestPlayers} onLoadSample={() => void loadSampleRoster()} />}
      <section className="panel callup" hidden={Boolean(guest) && active.length === 0}>
        <div className="panel-heading">
          <div><p className="eyebrow">1 · CONVOCATORIA</p><h2>¿Quiénes vinieron?</h2>
            <p className="callup-counter">👥 {selectedPlayers.length} de {active.length} del plantel{guests.length > 0 ? ` · ${selectedGuests.length} invitados` : ''}</p>
            {canManageRatings && <button type="button" className="paste-list-trigger" aria-haspopup="dialog" disabled={saving} onClick={() => { setListImportText(undefined); setListImportOpen(true) }}><span aria-hidden="true">📋</span>Pegar lista de WhatsApp</button>}
          </div>
          <div className="callup-actions">
            <button type="button" className="make-teams-button" disabled={saving} onClick={makeTeams}>Armar equipos →</button>
            {officialProposal && <button type="button" className={customMode ? 'custom-mode-toggle active' : 'custom-mode-toggle'} aria-label="Activar modo custom" aria-pressed={customMode} title="Modo custom" onClick={() => {
              const next = !customMode
              setCustomMode(next); setManualSelection(null)
              setMessage(next ? 'Modo custom activo: tocá un jugador de cada equipo para intercambiarlos libremente.' : 'Modo equilibrado activo.')
            }}>{customMode ? '✦' : '🛠️'}</button>}
          </div>
        </div>
        <TeamAssignmentControls
          players={active}
          assignments={assignments}
          proposal={match}
          onAssignmentChange={updateAssignment}
          onClear={() => { setFixedAssignments(noTeamAssignments); setAssignmentError(null); setManualSelection(null) }}
        />
        {assignmentError && <p className="detail-error" role="alert">{assignmentError}</p>}
        <div className="callup-groups" ref={callupRef}>{callupGroups.map((group) => <section className="callup-group" key={group.label}>
          <p className="callup-group-label">{group.label}</p>
          <CallupGroupChips entries={group.entries} selected={selected} onToggle={toggleCallup} />
        </section>)}</div>
        {active.length === 0 && !guest && <p className="muted">Todavía no hay jugadores en el plantel.</p>}
        {canManageRatings && <MatchGuestEditor key={JSON.stringify([userId, rosterId])} guests={guests} selected={selected} onAdd={addGuest} onToggle={toggleCallup} onRemove={removeGuest} />}
      </section>
      {match && <>
        <section className="versus" ref={versusRef}>
          {(['teamOne', 'teamTwo'] as const).map((side, index) => {
            const team = match[side]
            const ratedTeam = officialProposal?.[side]
            return <Fragment key={side}><div className={index === 0 ? 'team-card orange' : 'team-card blue'}>
              <p className="eyebrow">{team.name}</p>
              {ratedTeam && <><h2>{fmt(mean(ratedTeam))}</h2><span>media operativa</span></>}
              {team.players.map((player) => {
                const ratedPlayer = officialProposal && 'baseRating' in player ? player : null
                return <div className="team-player" key={player.id} data-player-id={player.id} data-team={side}>
                  {ratedPlayer ? <button type="button" className="team-player-detail" aria-label={`Ver ficha de ${player.name}`} onClick={() => void openPlayerDetail(ratedPlayer)}>
                    <i aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</i>{player.name}
                  </button> : <span className="team-player-detail"><i aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</i>{formatSharedPlayerName(player)}</span>}
                  {ratedPlayer && <button type="button" className="team-player-swap" disabled={assignments.has(player.id)} aria-label={assignments.has(player.id) ? `${player.name} está fijado` : `Cambiar a ${player.name} de equipo`} onClick={() => swapComparable(player.id, side)}>
                    <span className="team-player-details"><OffsetIndicator offset={latestOffsets.get(player.id)} /><small>{fmt(operationalRating(ratedPlayer))}</small></span>{assignments.has(player.id) ? '🔒' : '↔'}
                  </button>}
                </div>
              })}
            </div>{index === 0 && <div className="vs">VS {officialProposal && <MatchmakingExplanationControl proposal={officialProposal} manuallyAdjusted={officialProposal !== balancedProposal} />}
              <button type="button" className="team-swap-trigger" aria-label="Abrir cambios de jugadores" aria-haspopup="dialog"
                onClick={() => setTeamSwapOpen(true)}>↔</button>
            </div>}</Fragment>
          })}
        </section>
        {match.unassigned && <p className="unassigned">Sin asignar: <strong>{formatSharedPlayerName(match.unassigned)}</strong></p>}
        <section className="panel pitch-panel">
          <div className="panel-heading"><div><p className="eyebrow">2 · PIZARRA</p><h2>Cancha del partido</h2></div><div className="pitch-share-actions"><button type="button" onClick={shareProposal}>Compartir ↗</button><button type="button" onClick={() => void shareImage()}>Compartir imagen</button></div></div>
          <MatchDetailsFields details={matchDetails} onChange={setMatchDetails} />
          <div className="pitches"><Pitch team={match.teamOne} opponent={match.teamTwo} /><Pitch team={match.teamTwo} opponent={match.teamOne} /></div>
          {canManageRatings && rosterId && <PublicMatchLink rosterId={rosterId} match={match} chemistryPairs={chemistryPairs} details={matchDetails} onMessage={setMessage} />}
        </section>
        {canManageRatings && <section className="panel result"><p className="eyebrow">3 · RESULTADO</p>
          {recordableMatch ? <>
            <h2>¿Quién ganó?</h2>
            <div className="result-actions">
              <button type="button" className="orange-result" disabled={saving} onClick={() => openResultEditor('teamOne')}>Ganó Claro</button>
              <button type="button" className="draw-result" disabled={saving} onClick={() => openResultEditor('draw')}>Empate</button>
              <button type="button" className="blue-result" disabled={saving} onClick={() => openResultEditor('teamTwo')}>Ganó Oscuro</button>
            </div>
          </> : null}
        </section>}
      </>}
    </section>)}
    {canManageRatings && tab === 'history' && <Suspense fallback={<TabLoader />}><HistoryTab onRefresh={refreshRoster} history={history} saving={saving} hasMore={historyHasMore} loadingMore={historyLoadingMore} onEdit={openHistoryEditor} onDelete={deleteHistoryEntry} onLoadMore={loadMoreHistory} /></Suspense>}
    {assessmentOpen && rosterId && <Suspense fallback={null}><RatingAssessment players={active} onClose={() => setAssessmentOpen(false)} onApply={async (ratings) => {
      const updated = await applyRatingAssessment(rosterId, ratings)
      setPlayers((current) => current.map((entry) => updated.find((player) => player.id === entry.id) ?? entry))
      discardProposal(); setAssessmentOpen(false); setMessage('⚖️ Medias reajustadas con el orden que armaste.')
    }} /></Suspense>}
    {listImportOpen && canManageRatings && rosterId && <Suspense fallback={null}><WhatsAppListImport key={rosterId} players={active} scale={RATING_SCALE} rosterMean={rosterMean}
      hasSelection={selected.size > 0} initialText={listImportText} onApply={applyCallupList} onClose={() => setListImportOpen(false)} /></Suspense>}
    {editorOpen && <PlayerEditor draft={draft} editingPlayer={editingPlayer} players={active} saving={saving} onClose={() => { if (contactQueue) nextContact(); else setEditorOpen(false) }} queue={contactQueue ? contactQueueProgress(contactQueue) : null} onFinishQueue={finishContactQueue} onSubmit={(event) => void savePlayer(event)} onChange={setDraft} />}
    {pendingResult && recordableMatch && <ResultEditor result={pendingResult} goalDifference={goalDifference} saving={saving} participants={[...recordableMatch.teamOne.players, ...recordableMatch.teamTwo.players]} performanceRatings={performanceRatings} goalDrafts={goalDrafts} onPlayerGoalsChange={setPlayerGoals} onClose={closeResultEditor} onGoalDifferenceChange={setGoalDifference} onPerformanceChange={setPlayerPerformance} onSave={() => void record(pendingResult)} />}
    {teamSwapOpen && match && <TeamSwapDialog teams={match} manual={customMode || !officialProposal} selection={manualSelection} assignments={assignments}
      onClose={() => { setTeamSwapOpen(false); setManualSelection(null) }} onSelect={swapComparable} />}
    {editingHistory && <ResultEditor substitutions={<HistorySubstitutions slots={historySubstitutionSlots} players={players.map(({ id, name, archived }) => ({ id, name, active: !archived }))} unassignedPlayerId={editingHistory.unassignedPlayerId ?? null} drafts={historySubstitutionDrafts} saving={saving} onChange={setHistorySubstitution} />} result={historyResult} goalDifference={goalDifference} saving={saving} participants={historyParticipants} performanceRatings={performanceRatings} goalDrafts={goalDrafts} existingGoals={new Map(editingHistory.playerOffsets.map(({ playerId, goals }) => [playerId, goals]))} onPlayerGoalsChange={setPlayerGoals} onClose={closeHistoryEditor} onGoalDifferenceChange={setGoalDifference} onPerformanceChange={setPlayerPerformance} onResultChange={setHistoryResult} onSave={() => void saveHistoryEdit()} />}
    {canManageRatings && detailPlayer && <Suspense fallback={<TabLoader label="Cargando ficha…" />}><PlayerDetail player={players.find(({ id }) => id === detailPlayer.id) ?? detailPlayer} history={playerMatchHistory} loading={playerHistoryLoading} error={playerHistoryError} saving={saving} onReset={() => void resetLearning(detailPlayer)} onClose={closePlayerDetail}
      chemistryPanel={<Suspense fallback={<TabLoader label="Cargando química…" />}><PlayerChemistryPanel playerId={detailPlayer.id} players={players} pairs={chemistryPairs} /></Suspense>}
      card={<Suspense fallback={<TabLoader label="Armando la figurita…" />}><PlayerCard card={buildPlayerCard({ player: players.find(({ id }) => id === detailPlayer.id) ?? detailPlayer, rosterName: rosterName ?? 'Plantel', history: playerHistoryLoading || playerHistoryError ? [] : playerMatchHistory, chemistry: chemistryPairs, names: new Map(players.map(({ id, name }) => [id, name])) })} /></Suspense>}
      accountLink={rosterId ? <Suspense fallback={<TabLoader label="Cargando cuenta…" />}><PlayerAccountLink key={detailPlayer.id} rosterId={rosterId} player={players.find(({ id }) => id === detailPlayer.id) ?? detailPlayer} /></Suspense> : undefined} /></Suspense>}
    {previewPlayer && <PlayerPreviewSheet player={players.find(({ id }) => id === previewPlayer.id) ?? previewPlayer} onClose={() => setPreviewPlayer(null)} onOpenDetail={(player) => { setPreviewPlayer(null); void openPlayerDetail(player) }} />}
    {ratingInfoOpen && <RatingInfo onClose={() => setRatingInfoOpen(false)} />}
    {accountOpen && <AccountDialog userId={userId ?? ''} busy={saving} onClose={() => setAccountOpen(false)} onSignOut={() => void logout()} loadPreview={loadAccountDeletionPreview} onDelete={deleteAccount} />}
    {guest && loginGate && <LoginGateDialog reason={loginGate} playerCount={active.length} onClose={() => setLoginGate(null)} onLogin={() => { setLoginGate(null); guest.onLogin() }} />}
    {accessOpen && <RosterAccessDialog actorRole={rosterRole} entries={accessEntries} loading={accessLoading} loadError={accessLoadError} inviteError={accessActionError} inviting={inviting} actionUserId={actionUserId} onClose={closeAccess} onInvite={(role) => void invite(role)} onChangeRole={(entry, role) => void changeAccess(entry, role)} onRemove={(entry) => void changeAccess(entry, 'remove')} onTransfer={(entry) => void changeAccess(entry, 'transfer')} />}
    {confirmSheet}
    <nav className="bottom-nav" aria-label="Secciones">{([['squad', 'Plantel'], ['match', 'Nuevo partido'], ['history', 'Historial']] as const).map(([key, label]) => <button type="button" className={tab === key ? 'active' : ''} aria-current={tab === key ? 'page' : undefined} key={key} onClick={() => { if (key === tab) window.scrollTo({ top: 0, behavior: scrollTopBehavior(prefersReducedMotion()) }); else navigateTab(key) }}><NavIcon tab={key} />{label}</button>)}</nav>
    </>}
    {rosterSwitchTarget && <RosterSwitchConfirm
      onCancel={() => setRosterSwitchTarget(null)}
      onConfirm={() => { selectRoster(rosterSwitchTarget); setRosterSwitchTarget(null) }} />}
    <footer className="cafecito-support"><a href="https://cafecito.app/juanikitro" rel="noopener noreferrer" target="_blank">☕ <span>Doname un cafecito</span><span aria-hidden="true">↗</span></a></footer>
  </main>
}
