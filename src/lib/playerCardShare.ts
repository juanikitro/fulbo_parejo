import { positionLabel } from '../data/catalog'
import { formatStreak, type PlayerCardModel } from '../domain/playerCard'

/** The card as plain text: the fallback when an image cannot be shared. Never the exact rating. */
export function formatPlayerCardShareText(card: PlayerCardModel) {
  return [
    `${card.name} · ${card.rosterName}`,
    `Nivel: ${card.band.label} (${card.band.range})`,
    `Racha: ${formatStreak(card.streak)}`,
    ...card.partner ? [`Mejor dupla: ${card.partner.name} (${card.partner.matches} partidos juntos)`] : [],
    `Récord: ${card.record.win}G ${card.record.draw}E ${card.record.loss}P`,
    'Fulbo Parejo',
  ].join('\n')
}

/** Points of the evolution line inside a width × height box: only the shape, no scale. */
export function sparklinePoints(values: readonly number[], width: number, height: number): [number, number][] {
  if (!values.length) return []
  const min = Math.min(...values)
  const max = Math.max(...values)
  if (values.length === 1 || max === min) return [[0, height / 2], [width, height / 2]]
  const step = width / (values.length - 1)
  return values.map((value, index) => [index * step, ((max - value) / (max - min)) * height])
}

export function playerCardFileName(name: string) {
  const slug = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return slug ? `figurita-${slug}.png` : 'figurita.png'
}

const WIDTH = 1080
const HEIGHT = 1350
const BAND_TIERS = 7

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath()
  context.moveTo(x + radius, y)
  context.arcTo(x + width, y, x + width, y + height, radius)
  context.arcTo(x + width, y + height, x, y + height, radius)
  context.arcTo(x, y + height, x, y, radius)
  context.arcTo(x, y, x + width, y, radius)
  context.closePath()
}

/** Draws the 1080 × 1350 figurita, the portrait size feeds and stories crop well. */
export function drawPlayerCard(context: CanvasRenderingContext2D, card: PlayerCardModel) {
  const ink = '#fff5d6'
  const soft = '#c9d7bf'
  context.fillStyle = '#0c241b'; context.fillRect(0, 0, WIDTH, HEIGHT)
  context.fillStyle = '#123a2a'; for (let stripe = 0; stripe < WIDTH; stripe += 180) context.fillRect(stripe, 0, 90, HEIGHT)

  // The frame in the player's own colour.
  roundedRect(context, 60, 60, WIDTH - 120, HEIGHT - 120, 48)
  context.fillStyle = '#102e22'; context.fill()
  context.lineWidth = 14; context.strokeStyle = card.color; context.stroke()

  context.textAlign = 'center'
  context.font = '900 40px Archivo Black, system-ui'
  const fulbo = context.measureText('Fulbo').width
  const left = WIDTH / 2 - (fulbo + context.measureText('Parejo').width) / 2
  context.textAlign = 'left'
  context.fillStyle = ink; context.fillText('Fulbo', left, 150)
  context.fillStyle = '#ef4444'; context.fillText('Parejo', left + fulbo, 150)
  context.textAlign = 'center'
  context.fillStyle = soft; context.font = '700 28px Manrope, system-ui'
  context.fillText(card.rosterName.toUpperCase(), WIDTH / 2, 196, 820)

  // Identity: the icon on the player's colour, the name and the position.
  context.fillStyle = card.color; context.beginPath(); context.arc(WIDTH / 2, 340, 104, 0, Math.PI * 2); context.fill()
  context.lineWidth = 8; context.strokeStyle = ink; context.stroke()
  context.font = '108px system-ui'; context.textBaseline = 'middle'; context.fillStyle = '#172018'
  context.fillText(card.icon, WIDTH / 2, 348)
  context.textBaseline = 'alphabetic'
  context.fillStyle = ink; context.font = '900 86px Archivo Black, system-ui'
  context.fillText(card.name, WIDTH / 2, 546, 880)
  if (card.position) {
    context.fillStyle = soft; context.font = '700 30px Manrope, system-ui'
    context.fillText(positionLabel[card.position], WIDTH / 2, 596, 880)
  }

  // Level band, never the number.
  roundedRect(context, 150, 640, WIDTH - 300, 190, 32)
  context.fillStyle = card.color; context.fill()
  context.fillStyle = '#172018'; context.font = '800 26px Manrope, system-ui'
  context.fillText(`NIVEL ${card.band.range}`, WIDTH / 2, 692)
  context.font = '900 76px Archivo Black, system-ui'
  context.fillText(card.band.label.toUpperCase(), WIDTH / 2, 778, 700)
  const pip = 22; const gap = 14; const pipsLeft = WIDTH / 2 - (BAND_TIERS * pip + (BAND_TIERS - 1) * gap) / 2
  for (let tier = 0; tier < BAND_TIERS; tier += 1) {
    context.beginPath(); context.arc(pipsLeft + pip / 2 + tier * (pip + gap), 810, pip / 2 - 3, 0, Math.PI * 2)
    context.fillStyle = tier <= card.band.tier ? '#172018' : 'rgba(23, 32, 24, 0.22)'; context.fill()
  }

  // Streak, best partner and record.
  const rows: [string, string][] = [
    ['Racha', formatStreak(card.streak)],
    ['Mejor dupla', card.partner ? `${card.partner.name} · ${card.partner.matches} juntos` : 'Todavía sin dupla'],
    ['Récord', `${card.record.win}G  ${card.record.draw}E  ${card.record.loss}P`],
  ]
  rows.forEach(([label, value], index) => {
    const y = 900 + index * 66
    context.textAlign = 'left'; context.fillStyle = soft; context.font = '700 30px Manrope, system-ui'
    context.fillText(label, 160, y)
    context.textAlign = 'right'; context.fillStyle = ink; context.font = '800 34px Manrope, system-ui'
    context.fillText(value, WIDTH - 160, y, 520)
    if (index < rows.length - 1) { context.fillStyle = 'rgba(201, 215, 191, 0.2)'; context.fillRect(160, y + 24, WIDTH - 320, 2) }
  })

  // Evolution: the shape of the rating over time, with no scale.
  context.textAlign = 'left'; context.fillStyle = soft; context.font = '700 26px Manrope, system-ui'
  context.fillText('EVOLUCIÓN', 160, 1100)
  const points = sparklinePoints(card.evolution, WIDTH - 320, 110)
  if (points.length) {
    context.beginPath()
    points.forEach(([x, y], index) => index ? context.lineTo(160 + x, 1130 + y) : context.moveTo(160 + x, 1130 + y))
    context.lineWidth = 8; context.lineJoin = 'round'; context.lineCap = 'round'; context.strokeStyle = card.color; context.stroke()
    const [lastX, lastY] = points[points.length - 1]
    context.beginPath(); context.arc(160 + lastX, 1130 + lastY, 13, 0, Math.PI * 2); context.fillStyle = ink; context.fill()
  } else {
    context.fillStyle = ink; context.font = '700 30px Manrope, system-ui'; context.fillText('Se dibuja con el primer partido', 160, 1190)
  }
  context.textAlign = 'center'
}

/** Shares the figurita as a PNG (system share sheet, else download) and copies the text version. */
export async function sharePlayerCard(card: PlayerCardModel): Promise<'shared' | 'downloaded' | 'copied' | 'cancelled'> {
  const text = formatPlayerCardShareText(card)
  const canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = HEIGHT
  const context = canvas.getContext('2d')
  if (!context) { await navigator.clipboard?.writeText(text); return 'copied' }
  await document.fonts?.ready
  drawPlayerCard(context, card)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  const name = playerCardFileName(card.name)
  const file = blob && new File([blob], name, { type: 'image/png' })
  if (file && navigator.share && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); return 'shared' }
    catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled' }
  }
  try { await navigator.clipboard?.writeText(text) }
  catch (error) { if (!blob) throw error }
  if (!blob) return 'copied'
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url)
  return 'downloaded'
}
