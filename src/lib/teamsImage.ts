export type TeamsImageTeam = { label: string; players: readonly string[]; accent: string }
/** One player on the board: left/top are percentages of the pitch, as in the app's pitch. */
export type TeamsImagePitchPlayer = { label: string; icon: string; color: string; left: number; top: number }
export type TeamsImageInput = {
  appName: string
  title?: string
  /** Balance gap between both teams; omitted when it is not known (guest matches). */
  gap?: number
  teams: readonly [TeamsImageTeam, TeamsImageTeam]
  unassigned?: string
  /** Both pitches, drawn under the team cards; omitted for the plain card. */
  pitches?: readonly [readonly TeamsImagePitchPlayer[], readonly TeamsImagePitchPlayer[]]
}

export type DrawOp =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; fill: string; radius?: number; stroke?: string; lineWidth?: number }
  | { kind: 'circle'; x: number; y: number; r: number; fill?: string; stroke?: string; lineWidth?: number }
  | { kind: 'text'; text: string; x: number; y: number; font: string; fill: string; align: 'left' | 'center' | 'right'; maxWidth?: number }

const display = "'Archivo Black', 'Arial Black', system-ui, sans-serif"
const body = "Manrope, system-ui, -apple-system, 'Segoe UI', sans-serif"
const width = 1080
const margin = 60
const gutter = 30
const rowHeight = 58
const pitchHeight = 700

/** Pure layout of the shareable teams card: a list of draw operations, so it is testable without a canvas. */
export function layoutTeamsImage(input: TeamsImageInput): { width: number; height: number; ops: DrawOp[] } {
  const ops: DrawOp[] = []
  const columnWidth = (width - margin * 2 - gutter) / 2
  const rows = Math.max(...input.teams.map((team) => team.players.length), 1)
  const cardTop = 250
  const cardHeight = 110 + rows * rowHeight + 24
  const footerTop = cardTop + cardHeight + 30
  const pitchTop = footerTop + (input.unassigned ? 56 : 0) + 20
  const height = pitchTop + (input.pitches ? pitchHeight + 40 : 0) + 80

  ops.push({ kind: 'rect', x: 0, y: 0, w: width, h: height, fill: '#102e22' })
  const [first, ...rest] = input.appName.split(' ')
  ops.push({ kind: 'text', text: first ?? input.appName, x: width / 2, y: 96, font: `900 64px ${display}`, fill: '#fff5d6', align: 'right' })
  ops.push({ kind: 'text', text: rest.join(' ') || '', x: width / 2, y: 96, font: `900 64px ${display}`, fill: '#ef4444', align: 'left' })
  if (input.title) ops.push({ kind: 'text', text: input.title, x: width / 2, y: 148, font: `700 28px ${body}`, fill: '#c9d7bf', align: 'center', maxWidth: width - margin * 2 })
  if (input.gap !== undefined) {
    ops.push({ kind: 'rect', x: width / 2 - 190, y: 172, w: 380, h: 52, fill: '#ffffff1f', radius: 26 })
    ops.push({ kind: 'text', text: `Diferencia ${input.gap.toFixed(2)}`, x: width / 2, y: 207, font: `800 28px ${body}`, fill: '#fff5d6', align: 'center' })
  }

  input.teams.forEach((team, index) => {
    const left = margin + index * (columnWidth + gutter)
    ops.push({ kind: 'rect', x: left, y: cardTop, w: columnWidth, h: cardHeight, fill: '#ffffff12', radius: 28 })
    ops.push({ kind: 'rect', x: left, y: cardTop, w: columnWidth, h: 78, fill: team.accent, radius: 28 })
    ops.push({ kind: 'rect', x: left, y: cardTop + 40, w: columnWidth, h: 38, fill: team.accent })
    ops.push({ kind: 'text', text: team.label, x: left + columnWidth / 2, y: cardTop + 52, font: `900 36px ${display}`, fill: '#172018', align: 'center', maxWidth: columnWidth - 40 })
    team.players.forEach((player, row) => {
      ops.push({ kind: 'text', text: player, x: left + 30, y: cardTop + 130 + row * rowHeight, font: `800 32px ${body}`, fill: '#fff5d6', align: 'left', maxWidth: columnWidth - 60 })
    })
  })
  if (input.unassigned) {
    ops.push({ kind: 'text', text: `Sin asignar: ${input.unassigned}`, x: width / 2, y: footerTop + 30, font: `800 28px ${body}`, fill: '#fff5d6', align: 'center', maxWidth: width - margin * 2 })
  }
  input.pitches?.forEach((players, index) => {
    const left = margin + index * (columnWidth + gutter)
    ops.push({ kind: 'rect', x: left, y: pitchTop, w: columnWidth, h: pitchHeight, fill: '#20744b', radius: 24 })
    for (let stripe = 1; stripe < 7; stripe += 2) ops.push({ kind: 'rect', x: left, y: pitchTop + stripe * pitchHeight / 8, w: columnWidth, h: pitchHeight / 8, fill: '#1a6741' })
    ops.push({ kind: 'rect', x: left + 12, y: pitchTop + 12, w: columnWidth - 24, h: pitchHeight - 24, fill: 'transparent', stroke: '#d9f2c3', lineWidth: 5, radius: 16 })
    ops.push({ kind: 'rect', x: left + 12, y: pitchTop + pitchHeight / 2 - 2, w: columnWidth - 24, h: 4, fill: '#d9f2c3' })
    ops.push({ kind: 'circle', x: left + columnWidth / 2, y: pitchTop + pitchHeight / 2, r: 62, stroke: '#d9f2c3', lineWidth: 5 })
    ops.push({ kind: 'rect', x: left + columnWidth / 2 - 90, y: pitchTop + pitchHeight - 92, w: 180, h: 80, fill: 'transparent', stroke: '#d9f2c3', lineWidth: 5 })
    for (const player of players) {
      const x = left + (player.left / 100) * columnWidth
      const y = pitchTop + (player.top / 100) * pitchHeight
      ops.push({ kind: 'circle', x, y, r: 30, fill: player.color, stroke: '#fffbed', lineWidth: 4 })
      ops.push({ kind: 'text', text: player.icon, x, y: y + 10, font: `28px ${body}`, fill: '#172018', align: 'center' })
      ops.push({ kind: 'text', text: player.label, x, y: y - 42, font: `800 22px ${body}`, fill: '#fffbed', align: 'center', maxWidth: 150 })
    }
  })
  ops.push({ kind: 'text', text: input.appName, x: width / 2, y: height - 40, font: `700 22px ${body}`, fill: '#c9d7bf', align: 'center' })
  return { width, height, ops }
}

type Ctx = {
  fillStyle: string | CanvasGradient | CanvasPattern
  font: string
  textAlign: CanvasTextAlign
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number, maxWidth?: number): void
  beginPath(): void
  roundRect?(x: number, y: number, w: number, h: number, radius: number): void
  fill(): void
  strokeStyle: string | CanvasGradient | CanvasPattern
  lineWidth: number
  arc(x: number, y: number, radius: number, start: number, end: number): void
  stroke(): void
  strokeRect(x: number, y: number, w: number, h: number): void
}

/** Thin canvas adapter: replays the layout operations on a 2D context. */
export function drawOps(context: Ctx, ops: readonly DrawOp[]) {
  for (const op of ops) {
    if (op.kind === 'circle') {
      context.beginPath(); context.arc(op.x, op.y, op.r, 0, Math.PI * 2)
      if (op.fill) { context.fillStyle = op.fill; context.fill() }
      if (op.stroke) { context.strokeStyle = op.stroke; context.lineWidth = op.lineWidth ?? 1; context.stroke() }
    } else if (op.kind === 'rect' && op.stroke) {
      context.strokeStyle = op.stroke; context.lineWidth = op.lineWidth ?? 1
      if (op.radius && context.roundRect) { context.beginPath(); context.roundRect(op.x, op.y, op.w, op.h, op.radius); context.stroke() }
      else context.strokeRect(op.x, op.y, op.w, op.h)
    } else if (op.kind === 'rect') {
      context.fillStyle = op.fill
      if (op.radius && context.roundRect) { context.beginPath(); context.roundRect(op.x, op.y, op.w, op.h, op.radius); context.fill() }
      else context.fillRect(op.x, op.y, op.w, op.h)
    } else {
      context.fillStyle = op.fill
      context.font = op.font; context.textAlign = op.align
      context.fillText(op.text, op.x, op.y, op.maxWidth)
    }
  }
}

/** Renders the card to a PNG. Waits for the brand fonts; system fonts take over if they are not available. */
export async function renderTeamsImage(input: TeamsImageInput): Promise<Blob | null> {
  await document.fonts?.ready
  const layout = layoutTeamsImage(input)
  const canvas = document.createElement('canvas')
  canvas.width = layout.width; canvas.height = layout.height
  const context = canvas.getContext('2d')
  if (!context) return null
  drawOps(context, layout.ops)
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename
  document.body.append(anchor); anchor.click(); anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

type ShareEnv = {
  share?: (data: ShareData) => Promise<void>
  canShare?: (data: ShareData) => boolean
  download?: (blob: Blob, filename: string) => void
}

const browserShareEnv = (): ShareEnv => typeof navigator === 'undefined' ? {} : {
  share: navigator.share?.bind(navigator), canShare: navigator.canShare?.bind(navigator),
}

/** Shares the PNG with the native sheet when files are supported; otherwise downloads it. */
export async function shareTeamsImage(blob: Blob, text: string, env: ShareEnv = browserShareEnv()): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const download = env.download ?? downloadBlob
  const file = new File([blob], 'equipos.png', { type: 'image/png' })
  const data: ShareData = { files: [file], text }
  if (env.share && env.canShare?.(data)) {
    try { await env.share(data); return 'shared' }
    catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled' }
  }
  download(blob, 'equipos.png')
  return 'downloaded'
}

type MatchShareEnv = ShareEnv & { copy?: (text: string) => Promise<void> }

/**
 * Shares the teams image with the public match link written in the text. Some apps (WhatsApp on
 * iOS, for one) drop the text when a file is shared, so the link is also copied to the clipboard
 * first; the caller tells the user it can be pasted.
 */
export async function shareMatchImage(blob: Blob, text: string, link: string | undefined, env: MatchShareEnv = { ...browserShareEnv(), copy: (value) => navigator.clipboard.writeText(value) }) {
  let linkCopied = false
  if (link && env.copy) {
    try { await env.copy(link); linkCopied = true } catch { linkCopied = false }
  }
  return { outcome: await shareTeamsImage(blob, text, env), linkCopied }
}
