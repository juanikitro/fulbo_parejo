import { describe, expect, it, vi } from 'vitest'
import { layoutTeamsImage, shareMatchImage, shareTeamsImage, type TeamsImageInput } from './teamsImage'

const input: TeamsImageInput = {
  appName: 'Fulbo Parejo',
  title: 'Jueves',
  gap: 0.42,
  teams: [
    { label: 'Claro', players: ['Ana', 'Beto', 'Carla'], accent: '#ffb36e' },
    { label: 'Oscuro', players: ['Dani', 'Eli (invitado)'], accent: '#9dc4ff' },
  ],
}

const texts = (ops: ReturnType<typeof layoutTeamsImage>['ops']) => ops.flatMap((op) => op.kind === 'text' ? [op.text] : [])

describe('layoutTeamsImage', () => {
  it('draws the app name, both team labels, every player and the balance gap', () => {
    const { ops } = layoutTeamsImage(input)
    const all = texts(ops).join('|')
    for (const expected of ['Fulbo', 'Parejo', 'Jueves', 'Claro', 'Oscuro', 'Ana', 'Beto', 'Carla', 'Dani', 'Eli (invitado)', 'Diferencia 0.42']) {
      expect(all).toContain(expected)
    }
  })

  it('omits the gap when it is unknown and lists the unassigned player', () => {
    const { ops } = layoutTeamsImage({ ...input, gap: undefined, unassigned: 'Fede' })
    const all = texts(ops).join('|')
    expect(all).not.toContain('Diferencia')
    expect(all).toContain('Sin asignar: Fede')
  })

  it('grows with the biggest roster and keeps every text inside the canvas', () => {
    const small = layoutTeamsImage(input)
    const big = layoutTeamsImage({ ...input, teams: [{ ...input.teams[0], players: Array.from({ length: 11 }, (_, i) => `P${i}`) }, input.teams[1]] })
    expect(big.height).toBeGreaterThan(small.height)
    for (const op of big.ops) if (op.kind === 'text') {
      expect(op.y).toBeLessThanOrEqual(big.height)
      expect(op.x).toBeGreaterThanOrEqual(0)
      expect(op.x).toBeLessThanOrEqual(big.width)
    }
  })

  it('uses brand font stacks with system fallbacks', () => {
    const fonts = layoutTeamsImage(input).ops.flatMap((op) => op.kind === 'text' ? [op.font] : [])
    expect(fonts.every((font) => /system-ui|sans-serif/.test(font))).toBe(true)
    expect(fonts.some((font) => font.includes('Archivo Black'))).toBe(true)
  })
})

describe('shareTeamsImage', () => {
  const blob = new Blob(['x'], { type: 'image/png' })

  it('shares the file when the browser can share files', async () => {
    const share = vi.fn(async () => undefined)
    const download = vi.fn()
    const result = await shareTeamsImage(blob, 'texto', { share, canShare: () => true, download })
    expect(result).toBe('shared')
    const data = (share.mock.calls[0] as unknown as [ShareData])[0]
    expect(data.text).toBe('texto')
    expect(data.files?.[0]?.type).toBe('image/png')
    expect(download).not.toHaveBeenCalled()
  })

  it('falls back to a download when files are not shareable or sharing is missing', async () => {
    const download = vi.fn()
    expect(await shareTeamsImage(blob, 't', { share: vi.fn(), canShare: () => false, download })).toBe('downloaded')
    expect(await shareTeamsImage(blob, 't', { download })).toBe('downloaded')
    expect(download).toHaveBeenCalledTimes(2)
  })

  it('treats a dismissed share sheet as cancelled and a real failure as a download', async () => {
    const download = vi.fn()
    const abort = vi.fn(async () => { throw new DOMException('closed', 'AbortError') })
    expect(await shareTeamsImage(blob, 't', { share: abort, canShare: () => true, download })).toBe('cancelled')
    expect(download).not.toHaveBeenCalled()
    const fail = vi.fn(async () => { throw new Error('boom') })
    expect(await shareTeamsImage(blob, 't', { share: fail, canShare: () => true, download })).toBe('downloaded')
  })
})

describe('shareMatchImage', () => {
  const blob = new Blob(['x'], { type: 'image/png' })

  it('copies the public link first and shares the image with the link in the text', async () => {
    const calls: string[] = []
    const copy = vi.fn(async () => { calls.push('copy') })
    const share = vi.fn(async () => { calls.push('share') })
    const result = await shareMatchImage(blob, 'equipos\n\nMirá el partido: https://x/partido/1', 'https://x/partido/1', { share, canShare: () => true, copy })
    expect(result).toEqual({ outcome: 'shared', linkCopied: true })
    expect(calls).toEqual(['copy', 'share'])
    expect(copy).toHaveBeenCalledWith('https://x/partido/1')
    expect((share.mock.calls[0] as unknown as [ShareData])[0].text).toContain('https://x/partido/1')
  })

  it('still shares the image when the clipboard is unavailable', async () => {
    const copy = vi.fn(async () => { throw new Error('denied') })
    const result = await shareMatchImage(blob, 't', 'https://x/partido/1', { share: vi.fn(async () => {}), canShare: () => true, copy })
    expect(result).toEqual({ outcome: 'shared', linkCopied: false })
  })

  it('does not touch the clipboard without a link', async () => {
    const copy = vi.fn(async () => {})
    const download = vi.fn()
    expect(await shareMatchImage(blob, 't', undefined, { copy, download })).toEqual({ outcome: 'downloaded', linkCopied: false })
    expect(copy).not.toHaveBeenCalled()
  })
})
