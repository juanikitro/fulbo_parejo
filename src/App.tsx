import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { chemistryPairsFromHistory, chemistryScores, type ChemistryPair } from './domain/chemistry'
import { groupCallupPlayers } from './domain/callup'
import { performanceLevels, type PerformanceRating, type RecordedResult } from './domain/elo'
import { parseInitialRating, requestedBaseRating } from './domain/initialRating'
import { createMatchProposal, findComparableSwap } from './domain/matchmaking'
import { describeMatchProposal } from './domain/matchmakingExplanation'
import { isGoalkeeper, operationalRating, positions, type MatchProposal, type Player, type Position, type Team } from './domain/types'
import { playerColors, playerIcons, positionLabel } from './data/catalog'
import { formatMatchShareText } from './lib/matchShare'
import { acceptRosterInvitation, canWriteRoster, createPlayer, createRosterInvitation, ensureRoster, isRosterOwner, loadAccessibleRosters, loadActiveRosterId, saveActiveRosterId, loadChemistryHistory, loadHistory, loadLatestPlayerOffsets, loadPlayerMatchHistory, loadPlayers, manageMatchHistory, recordMatch, resetPlayerLearning, setArchived, updatePlayer, type HistoryEntry, type PlayerMatchHistoryEntry, type RosterSummary } from './lib/repository'
import { authErrorMessage } from './lib/authCallback'
import { isTransientError, retry } from './lib/retry'
import { browserStorage, clearPendingInvite, readInviteToken, rememberPendingInvite, resolveStartupRoster, type StartupDeps, type StartupRoster } from './lib/rosterStartup'
import RosterSwitcher from './views/RosterSwitcher'
import { signInWithGoogle, signOut, supabase } from './lib/supabase'

const SquadTab = lazy(() => import('./views/SquadTab'))
const HistoryTab = lazy(() => import('./views/HistoryTab'))
const PlayerDetail = lazy(() => import('./views/PlayerDetail'))
const LandingPage = lazy(() => import('./views/LandingPage'))

type Tab = 'squad' | 'match' | 'history'
type ThemePreference = 'system' | 'light' | 'dark'

const themeStorageKey = 'fulbo-parejo-theme-preference'
// Railway puts the API services to sleep when idle; the first requests after waking fail with 502/503 for a few seconds.
const rosterLoadRetry = { delaysMs: [1000, 2000, 3000, 4000, 5000], shouldRetry: isTransientError }
const fmt = (value: number) => value.toFixed(2)
const blankDraft = { name: '', baseRating: '6', preferredPosition: '', secondaryPosition: '', icon: playerIcons[0], color: playerColors[0] }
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

function TabLoader({ label = 'Cargando…', panel = false }: { label?: string; panel?: boolean }) {
  return <section className={`${panel ? 'panel ' : ''}tab-loader`} role="status" aria-live="polite"><span aria-hidden="true">⚽</span><p>{label}</p></section>
}

function NoticeToast({ message, onClose }: { message: string; onClose: () => void }) {
  return <aside className="notice-toast" role="status" aria-live="polite"><span className="notice-toast-icon" aria-hidden="true">✦</span><p>{message}</p><button type="button" aria-label="Cerrar notificación" onClick={onClose}>×</button></aside>
}

function PlayerEditor({
  draft,
  editingPlayer,
  saving,
  onClose,
  onSubmit,
  onChange,
}: {
  draft: typeof blankDraft
  editingPlayer: Player | null
  saving: boolean
  onClose: () => void
  onSubmit: (event: React.FormEvent) => void
  onChange: (draft: typeof blankDraft) => void
}) {
  const changePrimary = (position: Position | '') => onChange({
    ...draft,
    preferredPosition: position,
    secondaryPosition: !position || draft.secondaryPosition === position ? '' : draft.secondaryPosition,
  })
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <form className="player-form player-modal" role="dialog" aria-modal="true" aria-labelledby="player-editor-title" onMouseDown={(event) => event.stopPropagation()} onSubmit={onSubmit}>
      <div className="form-heading"><div><p className="eyebrow">{editingPlayer ? 'EDITAR JUGADOR' : 'NUEVO JUGADOR'}</p><h2 id="player-editor-title">{editingPlayer ? editingPlayer.name : 'Sumá al plantel'}</h2></div><button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
      <label className="field-label">🧑 Nombre<input autoFocus placeholder="Ej. Juan" value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} /></label>
      <label className="field-label">⭐ Media inicial<input type="number" min="0" max="100" step="any" required value={draft.baseRating} onChange={(event) => onChange({ ...draft, baseRating: event.target.value })} /></label>
      <fieldset className="picker-field"><legend>⚽ Posición preferida</legend><div className="position-picker" role="group" aria-label="Posición preferida"><button type="button" className={!draft.preferredPosition ? 'selected' : ''} aria-pressed={!draft.preferredPosition} onClick={() => changePrimary('')}>Sin posición</button>{positions.map((position) => <button type="button" className={draft.preferredPosition === position ? 'selected' : ''} aria-label={`Usar ${position}: ${positionLabel[position]}`} aria-pressed={draft.preferredPosition === position} key={position} onClick={() => changePrimary(position)}><strong>{position}</strong><span>{positionLabel[position]}</span></button>)}</div></fieldset>
      <label className="field-label">Posición secundaria <small>Opcional</small><select value={draft.secondaryPosition} disabled={!draft.preferredPosition} onChange={(event) => onChange({ ...draft, secondaryPosition: event.target.value })}>
        <option value="">{draft.preferredPosition ? 'Sin posición secundaria' : 'Primero elige una posición preferida'}</option>
        {positions.filter((position) => position !== draft.preferredPosition).map((position) => <option value={position} key={position}>{position} · {positionLabel[position]}</option>)}
      </select></label>
      <fieldset className="picker-field"><legend>🙂 Ícono</legend><div className="icon-picker player-icon-grid">{playerIcons.map((icon) => <button type="button" className={draft.icon === icon ? 'selected' : ''} aria-label={icon === '🦶' ? 'Usar pie desnudo' : `Usar ${icon}`} aria-pressed={draft.icon === icon} key={icon} onClick={() => onChange({ ...draft, icon })}>{icon}</button>)}</div></fieldset>
      <fieldset className="picker-field"><legend>🎨 Color <span className="color-value">{draft.color}</span></legend><div className="color-picker">{playerColors.map((color) => <button type="button" className={draft.color === color ? 'selected' : ''} aria-label={`Usar color ${color}`} aria-pressed={draft.color === color} key={color} onClick={() => onChange({ ...draft, color })}><i style={{ backgroundColor: color }} /></button>)}</div></fieldset>
      <div className="player-preview"><span style={{ backgroundColor: draft.color }}>{draft.icon}</span><strong>{draft.name || 'Tu jugador'}</strong><small>{draft.baseRating || '–'} de media</small></div>
      <button className="save-player" disabled={saving}>{editingPlayer ? 'Guardar cambios ✓' : 'Crear jugador ✓'}</button>
    </form>
  </div>
}

function MatchmakingExplanationControl({ proposal, manuallyAdjusted }: { proposal: MatchProposal; manuallyAdjusted: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { summary, criteria } = describeMatchProposal(proposal, { manuallyAdjusted })
  return <>
    <button type="button" className="balance-explanation-trigger" aria-label={`Explicar el armado: diferencia ${fmt(proposal.balanceGap)}`} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>Δ {fmt(proposal.balanceGap)}</button>
    <dialog ref={dialog} className="result-modal balance-explanation-dialog" aria-labelledby="balance-explanation-title" onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close() }}>
      <div className="form-heading"><div><p className="eyebrow">ARMADO</p><h2 id="balance-explanation-title">Cómo quedaron los equipos</h2></div><form method="dialog"><button type="submit" aria-label="Cerrar" autoFocus>×</button></form></div>
      <p>{summary}</p>
      <details><summary>Ver criterios</summary><ul>{criteria.map((criterion) => <li key={criterion}>{criterion}</li>)}</ul></details>
    </dialog>
  </>
}

function ResultEditor({ result, goalDifference, saving, participants, performanceRatings, goalDrafts, existingGoals, onClose, onGoalDifferenceChange, onPerformanceChange, onPlayerGoalsChange, onSave, onResultChange }: {
  result: RecordedResult
  goalDifference: string
  saving: boolean
  participants: Pick<Player, 'id' | 'name' | 'icon' | 'color'>[]
  performanceRatings: ReadonlyMap<string, PerformanceRating>
  goalDrafts: ReadonlyMap<string, string>
  existingGoals?: ReadonlyMap<string, number | null | undefined>
  onClose: () => void
  onGoalDifferenceChange: (value: string) => void
  onPerformanceChange: (playerId: string, rating: PerformanceRating) => void
  onPlayerGoalsChange: (playerId: string, value: string) => void
  onSave: () => void
  onResultChange?: (result: RecordedResult) => void
}) {
  const resultLabel = result === 'teamOne' ? '🏳️ Ganó Claro' : result === 'teamTwo' ? '🌑 Ganó Oscuro' : '🤝 Empate'
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section className="result-modal" role="dialog" aria-modal="true" aria-labelledby="result-editor-title" onMouseDown={(event) => event.stopPropagation()}>
      <div className="form-heading"><div><p className="eyebrow">3 · RESULTADO</p><h2 id="result-editor-title">Registrar partido</h2></div><button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
      {onResultChange ? <div className="modal-result-actions"><button type="button" className={result === 'teamOne' ? 'selected orange-result' : 'orange-result'} onClick={() => onResultChange('teamOne')}>Ganó Claro</button><button type="button" className={result === 'draw' ? 'selected draw-result' : 'draw-result'} onClick={() => onResultChange('draw')}>Empate</button><button type="button" className={result === 'teamTwo' ? 'selected blue-result' : 'blue-result'} onClick={() => onResultChange('teamTwo')}>Ganó Oscuro</button></div> : <p className="result-choice">{resultLabel}</p>}
      <label className="field-label" htmlFor="goal-difference">🥅 Diferencia de goles <small>opcional</small><input id="goal-difference" type="number" min="0" step="1" placeholder="Ej. 2" value={goalDifference} onChange={(event) => onGoalDifferenceChange(event.target.value)} /></label>
      <fieldset className="performance-field"><legend>⭐ ¿Cómo jugó cada uno?</legend><p>Normal está seleccionado por defecto.</p><div className="performance-list">{participants.map((player) => { const rating = performanceRatings.get(player.id) ?? 0; return <div className="performance-player" key={player.id}><span style={{ backgroundColor: player.color }}>{player.icon}</span><div className="performance-name"><strong>{player.name}</strong><small>{performanceLevels.find((level) => level.value === rating)!.label}</small></div><div className="performance-options" role="group" aria-label={`Cómo jugó ${player.name}`}>{performanceLevels.map(({ value, label }) => <button type="button" aria-label={`${player.name}: ${label}`} aria-pressed={rating === value} className={`performance-option performance-${value + 2}${rating === value ? ' selected' : ''}`} key={value} title={label} onClick={() => onPerformanceChange(player.id, value)}>{performanceSymbols[value]}</button>)}</div><label className="player-goals-field">Goles <small>opcional</small><input type="number" min="0" step="1" max="2147483647" aria-label={`Goles de ${player.name}`} value={goalDrafts.get(player.id) ?? existingGoals?.get(player.id) ?? ''} onChange={(event) => onPlayerGoalsChange(player.id, event.target.value)} /></label></div>})}</div></fieldset>
      <div className="modal-actions"><button type="button" className="cancel-button" onClick={onClose}>Cancelar</button><button className="save-player" disabled={saving} onClick={onSave}>Guardar resultado ✓</button></div>
    </section>
  </div>
}

function RatingInfo({ onClose }: { onClose: () => void }) {
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <section className="result-modal rating-info-modal" role="dialog" aria-modal="true" aria-labelledby="rating-info-title" onMouseDown={(event) => event.stopPropagation()}>
      <div className="form-heading"><div><p className="eyebrow">GUÍA DEL SISTEMA</p><h2 id="rating-info-title">Cómo funciona Fulbo Parejo</h2></div><button type="button" aria-label="Cerrar" onClick={onClose}>×</button></div>
      <div className="rating-info-content">
        <section><h3>La media que usa la app</h3><p><strong>Media base:</strong> la que cargás manualmente para cada jugador. <strong>Media aprendida:</strong> la que se actualiza después de cada partido.</p><p><strong>Media operativa:</strong> es la que usa Nuevo partido para equilibrar los equipos.</p><p className="rating-formula">40% media base + 60% media aprendida</p></section>
        <section><h3>Cómo se arman los equipos</h3><p>La app divide a los convocados en dos equipos de la misma cantidad y busca reducir al mínimo la diferencia entre sus medias operativas.</p><p><strong>Posiciones y arqueros:</strong> se tienen en cuenta como un ajuste suave. Si hay dos o más PO, intenta dejar uno por equipo; si hay uno solo, compensa al equipo que queda sin arquero. Las demás posiciones ayudan a repartir líneas y puestos, pero no son una formación obligatoria.</p><p><strong>Cantidad impar:</strong> prueba dejar fuera a cada convocado y elige al no asignado que permite el armado más equilibrado. No aplica rotación automática.</p></section>
        <section><h3>Cómo funciona el Elo</h3><p>Antes del partido se comparan las medias operativas promedio de ambos equipos. Ganarle a un equipo que era favorito suma más; perder contra uno más fuerte resta menos.</p><p>El empate también modifica las medias: el equipo que llegaba como menos favorito puede subir y el favorito bajar.</p><p><strong>Diferencia de goles:</strong> una victoria más amplia aumenta el cambio de Elo de forma gradual, con un tope para que una goleada no descontrole las medias.</p></section>
        <section><h3>Cómo jugó cada uno</h3><p>Al registrar el resultado, la valoración individual ajusta solamente el cambio de Elo de ese jugador en ese partido.</p><ul className="performance-explanation"><li><strong>Muy mal:</strong> 50% de lo que suma o 150% de lo que resta.</li><li><strong>Mal:</strong> 75% de lo que suma o 125% de lo que resta.</li><li><strong>Normal:</strong> 100% del cambio.</li><li><strong>Bien:</strong> 125% de lo que suma o 75% de lo que resta.</li><li><strong>Muy bien:</strong> 150% de lo que suma o 50% de lo que resta.</li></ul><p>Por eso, jugar <strong>muy bien</strong> potencia una victoria y amortigua una derrota; jugar <strong>muy mal</strong> hace lo contrario.</p></section>
        <section><h3>Química de los equipos</h3><p>La app aprende qué jugadores rinden mejor juntos según los partidos que compartieron en el mismo equipo.</p><p>Una victoria suma química, un empate suma menos y una derrota resta. Cuantos más partidos compartan, más confiable será esa señal.</p><p>Al armar equipos, la química sólo ajusta de forma gradual el equilibrio de medias y posiciones: busca juntar duplas que funcionan y separar las que vienen rindiendo peor.</p></section>
        <section><h3>Pizarra e intercambios</h3><p>La pizarra muestra a cada equipo sobre la cancha según la posición preferida de sus jugadores. Es sólo una representación visual: no cambia el armado, las medias ni el resultado.</p><p>El botón ↔ propone un cambio con un rival de posición o línea comparable y de media cercana. En modo custom, podés elegir libremente un jugador de cada equipo para intercambiarlos; después el cambio de medias se muestra, pero no se rebalancea de forma automática.</p></section>
        <section><h3>Historial y correcciones</h3><p>Podés editar o borrar un resultado desde Historial. La app recalcula las medias aprendidas recorriendo los partidos guardados, para que el plantel refleje la corrección sin perder el resto del historial.</p></section>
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

function pitchCoordinates(player: Player, players: Player[]) {
  const layout = player.preferredPosition ? pitchLayout[player.preferredPosition] : { left: 50, top: 50 }
  const matching = players.filter((entry) => entry.preferredPosition === player.preferredPosition)
  const offset = (matching.findIndex((entry) => entry.id === player.id) - (matching.length - 1) / 2) * 14
  return { left: Math.min(90, Math.max(10, layout.left + offset)), top: layout.top }
}

function Pitch({ team }: { team: Team }) {
  const players = [...team.players].sort((a, b) => Number(isGoalkeeper(b.preferredPosition)) - Number(isGoalkeeper(a.preferredPosition)))
  return <div className="pitch" aria-label={`Cancha ${team.name}`}><span className="centre-circle" />{players.map((player) => {
    const coordinate = pitchCoordinates(player, players)
    return <div className="pitch-player" key={player.id} style={{ left: `${coordinate.left}%`, top: `${coordinate.top}%` }} title={player.name}><span style={{ backgroundColor: player.color }}>{player.icon}</span><small>{player.name}</small></div>
  })}</div>
}

function downloadJson(players: Player[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), players }, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'fulbo-matchmaking.json'; anchor.click(); URL.revokeObjectURL(url)
}

async function shareMatch(teamOne: Team, teamTwo: Team) {
  const rosterHeight = Math.max(teamOne.players.length, teamTwo.players.length) * 36
  const pitchTop = 260 + rosterHeight
  const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = pitchTop + 760
  const context = canvas.getContext('2d')!
  context.fillStyle = '#102e22'; context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#fff5d6'; context.font = '900 58px Archivo Black, system-ui'; context.textAlign = 'center'; context.fillText('PARTIDO ARMADO', 540, 94)
  const drawPitch = (team: Team, left: number, accent: string) => {
    const top = pitchTop; const size = 400
    context.fillStyle = '#20744b'; context.fillRect(left, top, size, 690)
    context.fillStyle = '#1a6741'; for (let stripe = 0; stripe < 8; stripe += 2) context.fillRect(left + stripe * 50, top, 50, 690)
    context.strokeStyle = '#d9f2c3'; context.lineWidth = 7; context.strokeRect(left + 8, top + 8, size - 16, 674); context.beginPath(); context.moveTo(left, top + 345); context.lineTo(left + size, top + 345); context.stroke(); context.beginPath(); context.arc(left + 200, top + 345, 60, 0, Math.PI * 2); context.stroke()
    context.fillStyle = accent; context.fillRect(left, pitchTop - 78, size, 54); context.fillStyle = '#172018'; context.font = '900 28px Manrope, system-ui'; context.fillText(`${team.name} · ${fmt(team.operationalRating / team.players.length)}`, left + 200, pitchTop - 41)
    const players = [...team.players].sort((a, b) => Number(isGoalkeeper(b.preferredPosition)) - Number(isGoalkeeper(a.preferredPosition)))
    players.forEach((player) => {
      const coordinate = pitchCoordinates(player, players)
      const x = left + (coordinate.left / 100) * size; const y = top + (coordinate.top / 100) * 690
      context.fillStyle = player.color; context.beginPath(); context.arc(x, y, 27, 0, Math.PI * 2); context.fill(); context.strokeStyle = '#fffbed'; context.lineWidth = 4; context.stroke()
      context.fillStyle = '#172018'; context.font = '22px system-ui'; context.fillText(player.icon, x, y + 8)
      context.fillStyle = '#fffbed'; context.font = '800 16px Manrope, system-ui'; context.fillText(player.name, x, y - 39)
    })
  }
  const drawRoster = (team: Team, left: number) => {
    context.textAlign = 'left'; context.fillStyle = '#fff5d6'; context.font = '800 26px Manrope, system-ui'
    team.players.forEach((player, index) => context.fillText(`• ${player.name}`, left, 164 + index * 36))
    context.textAlign = 'center'
  }
  drawRoster(teamOne, 70); drawRoster(teamTwo, 610)
  drawPitch(teamOne, 70, '#ffb36e'); drawPitch(teamTwo, 610, '#9dc4ff')
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  const text = formatMatchShareText(teamOne, teamTwo)
  if (blob && navigator.canShare?.({ files: [new File([blob], 'partido.png', { type: 'image/png' })] })) { await navigator.share({ files: [new File([blob], 'partido.png', { type: 'image/png' })] }); return }
  await navigator.clipboard?.writeText(text)
  if (blob) { const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'partido.png'; anchor.click(); URL.revokeObjectURL(url) }
}

export default function App() {
  const configured = Boolean(supabase)
  const [tab, setTab] = useState<Tab>('match')
  const [themePreference, setThemePreference] = useState<ThemePreference>(loadThemePreference)
  const [sessionReady, setSessionReady] = useState(!configured)
  const [userId, setUserId] = useState<string | null>(null)
  const [rosterLoading, setRosterLoading] = useState(configured)
  const [rosterId, setRosterId] = useState<string | null>(null)
  const [rosters, setRosters] = useState<RosterSummary[]>([])
  const [isOwner, setIsOwner] = useState(false)
  const [canManageRatings, setCanManageRatings] = useState(false)
  const [players, setPlayers] = useState<Player[]>([])
  const [latestOffsets, setLatestOffsets] = useState(new Map<string, number>())
  const [chemistryPairs, setChemistryPairs] = useState<ChemistryPair[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [proposal, setProposal] = useState<MatchProposal | null>(null)
  const [balancedProposal, setBalancedProposal] = useState<MatchProposal | null>(null)
  const [customMode, setCustomMode] = useState(false)
  const [manualSelection, setManualSelection] = useState<{ playerId: string; team: 'teamOne' | 'teamTwo' } | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [historyHasMore, setHistoryHasMore] = useState(false)
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false)
  const [draft, setDraft] = useState(blankDraft)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null)
  const [pendingResult, setPendingResult] = useState<RecordedResult | null>(null)
  const [editingHistory, setEditingHistory] = useState<HistoryEntry | null>(null)
  const [historyResult, setHistoryResult] = useState<RecordedResult>('draw')
  const [goalDifference, setGoalDifference] = useState('')
  const [performanceRatings, setPerformanceRatings] = useState<Map<string, PerformanceRating>>(new Map())
  const [goalDrafts, setGoalDrafts] = useState<ReadonlyMap<string, string>>(new Map())
  const [detailPlayer, setDetailPlayer] = useState<Player | null>(null)
  const [playerMatchHistory, setPlayerMatchHistory] = useState<PlayerMatchHistoryEntry[]>([])
  const [playerHistoryLoading, setPlayerHistoryLoading] = useState(false)
  const [playerHistoryError, setPlayerHistoryError] = useState<string | null>(null)
  const detailRequest = useRef(0)
  const authenticatedUserId = useRef<string | null>(null)
  const [ratingInfoOpen, setRatingInfoOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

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
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0c1510' : '#0d4c36')
    }
    applyTheme()
    if (themePreference === 'system') media.addEventListener('change', applyTheme)
    return () => media.removeEventListener('change', applyTheme)
  }, [themePreference])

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
    const sync = (id: string | null) => {
      if (!live) return
      if (authenticatedUserId.current !== id) setRosterLoading(Boolean(id))
      authenticatedUserId.current = id
      setUserId(id)
      setSessionReady(true)
    }
    db.auth.getSession().then(({ data }) => sync(data.session?.user.id ?? null))
    const { data: listener } = db.auth.onAuthStateChange((_event, session) => sync(session?.user.id ?? null))
    return () => { live = false; listener.subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    const error = authErrorMessage()
    if (error) setMessage(`No se pudo iniciar sesión: ${error}`)
  }, [])

  useEffect(() => {
    const db = supabase
    if (!db || !userId) return
    let live = true
    const initializeRoster = async () => {
      setRosterLoading(true)
      try {
        const user = await retry(async () => {
          const { data, error } = await db.auth.getUser()
          if (error) throw error
          return data.user
        }, rosterLoadRetry)
        if (!user) return
        const deps: StartupDeps = {
          // Accepting an invitation is a write that may have applied despite a network failure, so it runs once.
          acceptInvitation: acceptRosterInvitation,
          loadAccessibleRosters: () => retry(loadAccessibleRosters, rosterLoadRetry),
          loadActiveRosterId: () => retry(() => loadActiveRosterId(user.id), rosterLoadRetry),
          saveActiveRosterId: (id) => saveActiveRosterId(user.id, id),
          ensureRoster: () => retry(() => ensureRoster(user), rosterLoadRetry),
        }
        const token = readInviteToken(window.location.search, browserStorage())
        let startup: StartupRoster
        try {
          startup = await resolveStartupRoster(token, deps)
        } catch (error) {
          // A used or expired invitation must not lock the account out of its other rosters.
          if (!token) throw error
          if (live) setMessage(error instanceof Error ? error.message : 'No se pudo aceptar la invitación.')
          startup = await resolveStartupRoster(null, deps)
        } finally {
          if (token) { clearPendingInvite(browserStorage()); window.history.replaceState({}, '', window.location.pathname) }
        }
        if (live) { setRosters(startup.rosters); setRosterId(startup.rosterId); if (startup.joined) setMessage('Te sumaste al plantel compartido.') }
      } catch (error) { if (live) setMessage(error instanceof Error ? error.message : 'No se pudo cargar tu plantel.') }
      finally { if (live) setRosterLoading(false) }
    }
    void initializeRoster()
    return () => { live = false }
  }, [userId])

  useEffect(() => {
    const db = supabase
    if (!db || !userId || !rosterId) return
    let live = true
    const load = async () => {
      setRosterLoading(true)
      try {
        const [loadedPlayers, loadedHistory, loadedOffsets, loadedChemistry, owner, canManage] = await retry(() => Promise.all([loadPlayers(rosterId), loadHistory(rosterId), loadLatestPlayerOffsets(rosterId), loadChemistryHistory(rosterId), isRosterOwner(rosterId, userId), canWriteRoster(rosterId)]), rosterLoadRetry)
        if (live) {
          setIsOwner(owner); setCanManageRatings(canManage); setPlayers(loadedPlayers); setLatestOffsets(loadedOffsets); setChemistryPairs(chemistryPairsFromHistory(loadedChemistry)); setSelected(new Set()); setProposal(null); setBalancedProposal(null); setCustomMode(false); setManualSelection(null); setHistory(loadedHistory.entries); setHistoryHasMore(loadedHistory.hasMore)
        }
      } catch (error) { if (live) setMessage(error instanceof Error ? error.message : 'No se pudo cargar tu plantel.') }
      finally { if (live) setRosterLoading(false) }
    }
    void load()
    return () => { live = false }
  }, [rosterId, userId])

  const active = players.filter((player) => !player.archived)
  const selectedPlayers = players.filter((player) => selected.has(player.id) && !player.archived)
  const mean = (team: Team) => team.operationalRating / team.players.length
  const discardProposal = () => { setProposal(null); setBalancedProposal(null); setCustomMode(false); setManualSelection(null); setPendingResult(null); setGoalDifference(''); setPerformanceRatings(new Map()); setGoalDrafts(new Map()) }
  const selectRoster = (nextRosterId: string) => {
    if (nextRosterId === rosterId) return
    if ((selected.size > 0 || proposal) && !window.confirm('¿Cambiar de plantel? Se descartan la convocatoria y los equipos armados.')) return
    closePlayerDetail(); discardProposal(); setCanManageRatings(false); setSelected(new Set()); setPlayers([]); setHistory([]); setHistoryHasMore(false); setRosterId(nextRosterId)
    if (userId) void saveActiveRosterId(userId, nextRosterId).catch(() => setMessage('No pudimos recordar este plantel para tu próximo ingreso.'))
  }
  const makeTeams = () => {
    try {
      const next = createMatchProposal(selectedPlayers, chemistryScores(chemistryPairs), chemistryScores(chemistryPairs, { sufficientEvidenceOnly: true }))
      setProposal(next); setBalancedProposal(next); setCustomMode(false); setManualSelection(null)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo armar el partido.')
    }
  }
  const swapDirectly = (oneId: string, twoId: string) => {
    if (!proposal) return
    const teamOnePlayers = proposal.teamOne.players.map((player) => player.id === oneId ? proposal.teamTwo.players.find((entry) => entry.id === twoId)! : player)
    const teamTwoPlayers = proposal.teamTwo.players.map((player) => player.id === twoId ? proposal.teamOne.players.find((entry) => entry.id === oneId)! : player)
    const teamOne = { ...proposal.teamOne, players: teamOnePlayers, operationalRating: teamOnePlayers.reduce((sum, entry) => sum + operationalRating(entry), 0) }
    const teamTwo = { ...proposal.teamTwo, players: teamTwoPlayers, operationalRating: teamTwoPlayers.reduce((sum, entry) => sum + operationalRating(entry), 0) }
    setProposal({ ...proposal, teamOne, teamTwo, balanceGap: Math.abs(teamOne.operationalRating - teamTwo.operationalRating) })
  }
  const selectManualPlayer = (playerId: string, team: 'teamOne' | 'teamTwo') => {
    if (!manualSelection) { setManualSelection({ playerId, team }); setMessage('Modo custom: elegí un jugador del otro equipo para intercambiar.'); return }
    if (manualSelection.team === team) { setManualSelection({ playerId, team }); setMessage('Elegí ahora un jugador del otro equipo.'); return }
    swapDirectly(team === 'teamOne' ? playerId : manualSelection.playerId, team === 'teamTwo' ? playerId : manualSelection.playerId)
    setManualSelection(null)
  }
  const swapComparable = (playerId: string, source: 'teamOne' | 'teamTwo') => {
    if (!proposal) return
    if (customMode) { selectManualPlayer(playerId, source); return }
    const origin = source === 'teamOne' ? proposal.teamOne : proposal.teamTwo
    const destination = source === 'teamOne' ? proposal.teamTwo : proposal.teamOne
    const player = origin.players.find((entry) => entry.id === playerId)
    if (!player) return
    const counterpart = findComparableSwap(player, destination.players)
    if (!counterpart) { setMessage(`No hay un cambio compatible para ${player.name}.`); return }
    const nextOrigin = origin.players.map((entry) => entry.id === player.id ? counterpart : entry)
    const nextDestination = destination.players.map((entry) => entry.id === counterpart.id ? player : entry)
    const teamOnePlayers = source === 'teamOne' ? nextOrigin : nextDestination
    const teamTwoPlayers = source === 'teamOne' ? nextDestination : nextOrigin
    const teamOne = { ...proposal.teamOne, players: teamOnePlayers, operationalRating: teamOnePlayers.reduce((sum, entry) => sum + operationalRating(entry), 0) }
    const teamTwo = { ...proposal.teamTwo, players: teamTwoPlayers, operationalRating: teamTwoPlayers.reduce((sum, entry) => sum + operationalRating(entry), 0) }
    setProposal({ ...proposal, teamOne, teamTwo, balanceGap: Math.abs(teamOne.operationalRating - teamTwo.operationalRating) })
    setMessage(`🔄 ${player.name} cambió por ${counterpart.name}.`)
  }
  const openPlayerEditor = (player?: Player) => {
    setEditingPlayer(player ?? null)
    setDraft(player ? { name: player.name, baseRating: String(player.baseRating), preferredPosition: player.preferredPosition ?? '', secondaryPosition: player.secondaryPosition ?? '', icon: player.icon, color: player.color } : blankDraft)
    setEditorOpen(true)
  }
  const openResultEditor = (result: RecordedResult) => {
    if (!proposal) return
    setPerformanceRatings(new Map([...proposal.teamOne.players, ...proposal.teamTwo.players].map((player) => [player.id, 0] as const)))
    setGoalDrafts(new Map())
    setPendingResult(result)
  }
  const closeResultEditor = () => { setPendingResult(null); setGoalDifference(''); setPerformanceRatings(new Map()); setGoalDrafts(new Map()) }
  const openHistoryEditor = (entry: HistoryEntry) => {
    setEditingHistory(entry)
    setHistoryResult(entry.outcome === 'team_one' ? 'teamOne' : entry.outcome === 'team_two' ? 'teamTwo' : 'draw')
    setGoalDifference(entry.goalDifference === null ? '' : String(entry.goalDifference))
    setPerformanceRatings(new Map(entry.playerOffsets.map(({ playerId, performanceRating }) => [playerId, performanceRating] as const)))
    setGoalDrafts(new Map())
  }
  const closeHistoryEditor = () => { setEditingHistory(null); setGoalDifference(''); setPerformanceRatings(new Map()); setGoalDrafts(new Map()) }
  const setPlayerPerformance = (playerId: string, rating: PerformanceRating) => setPerformanceRatings((current) => new Map(current).set(playerId, rating))
  const setPlayerGoals = (playerId: string, value: string) => setGoalDrafts((current) => new Map(current).set(playerId, value))
  const loadMoreHistory = async () => {
    if (!rosterId || historyLoadingMore || !historyHasMore) return
    setHistoryLoadingMore(true)
    try {
      const page = await loadHistory(rosterId, history.length)
      setHistory((current) => [...current, ...page.entries.filter((entry) => !current.some((currentEntry) => currentEntry.id === entry.id))])
      setHistoryHasMore(page.hasMore)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudieron cargar los partidos anteriores.') }
    finally { setHistoryLoadingMore(false) }
  }
  const openPlayerDetail = async (player: Player) => {
    if (!rosterId) return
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
  const closePlayerDetail = () => { detailRequest.current += 1; setDetailPlayer(null); setPlayerMatchHistory([]); setPlayerHistoryError(null) }
  const savePlayer = async (event: React.FormEvent) => {
    event.preventDefault(); if (!rosterId || !draft.name.trim()) return
    const rating = parseInitialRating(draft.baseRating)
    if (rating === null) { setMessage('Ingresá una media inicial entre 0 y 100.'); return }
    setSaving(true)
    try {
      const attributes = { name: draft.name, preferredPosition: (draft.preferredPosition || undefined) as Position | undefined, icon: draft.icon, color: draft.color }
      const secondaryPosition = (draft.secondaryPosition || undefined) as Position | undefined
      const baseChange = editingPlayer ? requestedBaseRating(rating, editingPlayer.baseRating) : null
      const player = editingPlayer
        ? await updatePlayer(editingPlayer.id, { ...attributes, secondaryPosition: secondaryPosition ?? null, baseRating: baseChange })
        : await createPlayer(rosterId, { ...attributes, secondaryPosition, baseRating: rating, learnedRating: rating, eloSeed: rating })
      setPlayers((current) => editingPlayer ? current.map((entry) => entry.id === player.id ? player : entry) : [...current, player])
      discardProposal(); setEditorOpen(false); setEditingPlayer(null); setDraft(blankDraft)
      if (baseChange !== null) setMessage('Media inicial actualizada. Se conservó el aprendizaje.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo guardar el jugador.') } finally { setSaving(false) }
  }
  const resetLearning = async (player: Player) => {
    if (!canManageRatings || saving || !window.confirm(`¿Reiniciar la media aprendida de ${player.name}? Se conservarán los partidos.`)) return
    setSaving(true)
    try {
      const updated = await resetPlayerLearning(player.id)
      setPlayers((current) => current.map((entry) => entry.id === updated.id ? updated : entry))
      discardProposal()
      setMessage('Media aprendida reiniciada. Se conservaron los partidos.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo reiniciar la media aprendida.') }
    finally { setSaving(false) }
  }
  const archive = async (player: Player) => {
    if (!window.confirm(`¿Archivar a ${player.name}? Podés recuperarlo luego desde la base de datos.`)) return
    try { await setArchived(player.id, true); setPlayers((current) => current.map((entry) => entry.id === player.id ? { ...entry, archived: true } : entry)); setSelected((current) => { const next = new Set(current); next.delete(player.id); return next }); discardProposal() } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo archivar el jugador.') }
  }
  const record = async (result: RecordedResult) => {
    if (!proposal || !rosterId) return
    setSaving(true)
    try {
      const margin = goalDifference === '' ? undefined : Number(goalDifference)
      if (margin !== undefined && (!Number.isInteger(margin) || margin < 0)) throw new Error('La diferencia de goles debe ser un entero positivo.')
      await recordMatch(rosterId, proposal.teamOne, proposal.teamTwo, proposal.unassigned?.id, result, margin, performanceRatings, parseGoalDrafts(goalDrafts))
      const [updatedPlayers, updatedHistory, updatedOffsets, updatedChemistry] = await Promise.all([loadPlayers(rosterId), loadHistory(rosterId), loadLatestPlayerOffsets(rosterId), loadChemistryHistory(rosterId)])
      setPlayers(updatedPlayers); setHistory(updatedHistory.entries); setHistoryHasMore(updatedHistory.hasMore); setLatestOffsets(updatedOffsets); setChemistryPairs(chemistryPairsFromHistory(updatedChemistry)); discardProposal(); setMessage('Resultado guardado y medias actualizadas.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo registrar el resultado.') } finally { setSaving(false) }
  }
  const saveHistoryEdit = async () => {
    if (!editingHistory || !rosterId) return
    setSaving(true)
    try {
      const margin = goalDifference === '' ? undefined : Number(goalDifference)
      if (margin !== undefined && (!Number.isInteger(margin) || margin < 0)) throw new Error('La diferencia de goles debe ser un entero positivo.')
      await manageMatchHistory(editingHistory.id, 'edit', historyResult === 'teamOne' ? 'team_one' : historyResult === 'teamTwo' ? 'team_two' : 'draw', margin, performanceRatings, parseGoalDrafts(goalDrafts))
      const [updatedPlayers, updatedHistory, updatedOffsets, updatedChemistry] = await Promise.all([loadPlayers(rosterId), loadHistory(rosterId), loadLatestPlayerOffsets(rosterId), loadChemistryHistory(rosterId)])
      setPlayers(updatedPlayers); setHistory(updatedHistory.entries); setHistoryHasMore(updatedHistory.hasMore); setLatestOffsets(updatedOffsets); setChemistryPairs(chemistryPairsFromHistory(updatedChemistry)); discardProposal(); closeHistoryEditor(); setMessage('Partido editado y medias recalculadas.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo editar el partido.') } finally { setSaving(false) }
  }
  const deleteHistoryEntry = async (entry: HistoryEntry) => {
    if (!rosterId || !window.confirm('¿Borrar este partido? Se recalcularán las medias Elo.')) return
    setSaving(true)
    try {
      await manageMatchHistory(entry.id, 'delete')
      const [updatedPlayers, updatedHistory, updatedOffsets, updatedChemistry] = await Promise.all([loadPlayers(rosterId), loadHistory(rosterId), loadLatestPlayerOffsets(rosterId), loadChemistryHistory(rosterId)])
      setPlayers(updatedPlayers); setHistory(updatedHistory.entries); setHistoryHasMore(updatedHistory.hasMore); setLatestOffsets(updatedOffsets); setChemistryPairs(chemistryPairsFromHistory(updatedChemistry)); discardProposal(); setMessage('Partido borrado y medias recalculadas.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo borrar el partido.') } finally { setSaving(false) }
  }
  const logout = async () => {
    setSaving(true)
    try { await signOut() } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo cerrar sesión.') } finally { setSaving(false) }
  }
  const login = async () => {
    if (!configured) { setMessage('Conectá Supabase para usar tu plantel privado: faltan sus variables públicas en este entorno.'); return }
    rememberPendingInvite(window.location.search, browserStorage())
    try { await signInWithGoogle() } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo iniciar sesión.') }
  }
  const invite = async () => {
    if (!rosterId) return
    setSaving(true)
    try {
      const invitation = await createRosterInvitation(rosterId)
      const url = `${window.location.origin}${window.location.pathname}?invite=${invitation.token}`
      try { await navigator.clipboard.writeText(url); setMessage('Link de invitación copiado. Vence en 7 días y se usa una sola vez.') }
      catch { window.prompt('Copiá este link de invitación:', url); setMessage('Compartí el link antes de que venza.') }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo crear la invitación.') } finally { setSaving(false) }
  }
  const historyParticipants = editingHistory?.playerOffsets.map((participant) => players.find((player) => player.id === participant.playerId) ?? { id: participant.playerId, name: participant.playerName, icon: '⚽', color: '#879381' }) ?? []

  if (!sessionReady) return <main className="app-shell"><header className="topbar"><h1>Fulbo<em>Parejo</em></h1><ThemeSelector preference={themePreference} onChange={changeThemePreference} /></header><section className="panel"><h2>Cargando tu vestuario…</h2></section></main>
  if (!userId) return <main className="landing-shell">{message && <NoticeToast message={message} onClose={() => setMessage(null)} />}<Suspense fallback={<TabLoader label="Armando la portada…" />}><LandingPage onLogin={() => void login()} themeControl={<ThemeSelector preference={themePreference} onChange={changeThemePreference} />} /></Suspense></main>

  return <main className="app-shell">
    {message && <NoticeToast message={message} onClose={() => setMessage(null)} />}
    <header className="topbar"><div className="topbar-brand"><h1>Fulbo<em>Parejo</em></h1>{rosterId && rosters.length > 1 ? <RosterSwitcher currentId={rosterId} rosters={rosters} userId={userId} disabled={saving || rosterLoading} onSelect={selectRoster} /> : null}</div><div className="header-actions"><SystemHelpButton onOpen={() => setRatingInfoOpen(true)} /><ThemeSelector preference={themePreference} onChange={changeThemePreference} />{isOwner && <button className="invite-button" aria-label="Invitar al plantel" title="Invitar al plantel" disabled={saving} onClick={() => void invite()}>🔗</button>}<button className="logout-button" aria-label="Salir" title="Salir" disabled={saving} onClick={() => void logout()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4H5v16h9" /><path d="M11 12h9m-3-3 3 3-3 3" /></svg></button></div></header>
    {tab === 'squad' && <Suspense fallback={<TabLoader />}><SquadTab activePlayers={active} players={players} latestOffsets={latestOffsets} onCreatePlayer={() => openPlayerEditor()} onOpenPlayerDetail={openPlayerDetail} onEditPlayer={openPlayerEditor} onArchivePlayer={archive} onExport={() => downloadJson(players)} /></Suspense>}
    {tab === 'match' && (rosterLoading ? <TabLoader panel label="Cargando tu plantel…" /> : <section className="match-flow"><section className="panel callup"><div className="panel-heading"><div><p className="eyebrow">1 · CONVOCATORIA</p><h2>¿Quiénes vinieron?</h2><p className="callup-counter">👥 {selectedPlayers.length} de {active.length} confirmados</p></div><div className="callup-actions"><button className="make-teams-button" onClick={makeTeams}>Armar equipos →</button>{proposal && <button className={customMode ? 'custom-mode-toggle active' : 'custom-mode-toggle'} aria-label="Activar modo custom" title="Modo custom" onClick={() => { const next = !customMode; setCustomMode(next); setManualSelection(null); setMessage(next ? 'Modo custom activo: tocá un jugador de cada equipo para intercambiarlos libremente.' : 'Modo equilibrado activo.') }}>{customMode ? '✦' : '🛠️'}</button>}</div></div><div className="callup-groups">{groupCallupPlayers(active).map((group) => <section className="callup-group" key={group.label}><p className="callup-group-label">{group.label}</p><div className="callup-group-chips">{group.players.map((player) => <button className={selected.has(player.id) ? 'player-chip selected' : 'player-chip'} key={player.id} onClick={() => setSelected((current) => { const next = new Set(current); next.has(player.id) ? next.delete(player.id) : next.add(player.id); return next })}><span style={{ backgroundColor: player.color }}>{player.icon}</span>{player.name}</button>)}</div></section>)}</div>{active.length === 0 && <p className="muted">Primero cargá los jugadores desde Plantel.</p>}</section>
      {proposal && <><section className="versus"><div className="team-card orange"><p className="eyebrow">{proposal.teamOne.name}</p><h2>{fmt(mean(proposal.teamOne))}</h2><span>media operativa</span>{proposal.teamOne.players.map((player) => <div className="team-player" key={player.id}><button type="button" className="team-player-detail" aria-label={`Ver ficha de ${player.name}`} onClick={() => void openPlayerDetail(player)}><i style={{ backgroundColor: player.color }}>{player.icon}</i>{player.name}</button><button type="button" className="team-player-swap" aria-label={`Cambiar a ${player.name} de equipo`} onClick={() => swapComparable(player.id, 'teamOne')}><span className="team-player-details"><OffsetIndicator offset={latestOffsets.get(player.id)} /><small>{fmt(operationalRating(player))}</small></span>↔</button></div>)}</div><div className="vs">VS <MatchmakingExplanationControl proposal={proposal} manuallyAdjusted={proposal !== balancedProposal} /></div><div className="team-card blue"><p className="eyebrow">{proposal.teamTwo.name}</p><h2>{fmt(mean(proposal.teamTwo))}</h2><span>media operativa</span>{proposal.teamTwo.players.map((player) => <div className="team-player" key={player.id}><button type="button" className="team-player-detail" aria-label={`Ver ficha de ${player.name}`} onClick={() => void openPlayerDetail(player)}><i style={{ backgroundColor: player.color }}>{player.icon}</i>{player.name}</button><button type="button" className="team-player-swap" aria-label={`Cambiar a ${player.name} de equipo`} onClick={() => swapComparable(player.id, 'teamTwo')}><span className="team-player-details"><OffsetIndicator offset={latestOffsets.get(player.id)} /><small>{fmt(operationalRating(player))}</small></span>↔</button></div>)}</div></section>{proposal.unassigned && <p className="unassigned">Sin asignar: <strong>{proposal.unassigned.name}</strong></p>}<section className="panel pitch-panel"><div className="panel-heading"><div><p className="eyebrow">2 · PIZARRA</p><h2>Cancha del partido</h2></div><button onClick={() => void shareMatch(proposal.teamOne, proposal.teamTwo)}>Compartir ↗</button></div><div className="pitches"><Pitch team={proposal.teamOne} /><Pitch team={proposal.teamTwo} /></div></section><section className="panel result"><p className="eyebrow">3 · RESULTADO</p><h2>¿Quién ganó?</h2><div className="result-actions"><button className="orange-result" disabled={saving} onClick={() => openResultEditor('teamOne')}>Ganó Claro</button><button className="draw-result" disabled={saving} onClick={() => openResultEditor('draw')}>Empate</button><button className="blue-result" disabled={saving} onClick={() => openResultEditor('teamTwo')}>Ganó Oscuro</button></div></section></>}</section>)}
    {tab === 'history' && <Suspense fallback={<TabLoader />}><HistoryTab history={history} saving={saving} hasMore={historyHasMore} loadingMore={historyLoadingMore} onEdit={openHistoryEditor} onDelete={deleteHistoryEntry} onLoadMore={loadMoreHistory} /></Suspense>}
    {editorOpen && <PlayerEditor draft={draft} editingPlayer={editingPlayer} saving={saving} onClose={() => setEditorOpen(false)} onSubmit={(event) => void savePlayer(event)} onChange={setDraft} />}
    {pendingResult && proposal && <ResultEditor result={pendingResult} goalDifference={goalDifference} saving={saving} participants={[...proposal.teamOne.players, ...proposal.teamTwo.players]} performanceRatings={performanceRatings} goalDrafts={goalDrafts} onPlayerGoalsChange={setPlayerGoals} onClose={closeResultEditor} onGoalDifferenceChange={setGoalDifference} onPerformanceChange={setPlayerPerformance} onSave={() => void record(pendingResult)} />}
    {editingHistory && <ResultEditor result={historyResult} goalDifference={goalDifference} saving={saving} participants={historyParticipants} performanceRatings={performanceRatings} goalDrafts={goalDrafts} existingGoals={new Map(editingHistory.playerOffsets.map(({ playerId, goals }) => [playerId, goals]))} onPlayerGoalsChange={setPlayerGoals} onClose={closeHistoryEditor} onGoalDifferenceChange={setGoalDifference} onPerformanceChange={setPlayerPerformance} onResultChange={setHistoryResult} onSave={() => void saveHistoryEdit()} />}
    {detailPlayer && <Suspense fallback={<TabLoader label="Cargando ficha…" />}><PlayerDetail player={players.find(({ id }) => id === detailPlayer.id) ?? detailPlayer} history={playerMatchHistory} loading={playerHistoryLoading} error={playerHistoryError} saving={saving} onReset={canManageRatings ? () => void resetLearning(detailPlayer) : undefined} onClose={closePlayerDetail} /></Suspense>}
    {ratingInfoOpen && <RatingInfo onClose={() => setRatingInfoOpen(false)} />}
    <footer className="cafecito-support"><a href="https://cafecito.app/juanikitro" rel="noopener noreferrer" target="_blank">☕ <span>Doname un cafecito</span><span aria-hidden="true">↗</span></a></footer>
    <nav className="bottom-nav">{([['squad', '👥', 'Plantel'], ['match', '⚽', 'Nuevo partido'], ['history', '📋', 'Historial']] as const).map(([key, icon, label]) => <button className={tab === key ? 'active' : ''} key={key} onClick={() => setTab(key)}><span>{icon}</span>{label}</button>)}</nav>
  </main>
}
