import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ConfirmSheet, createConfirmController, type ConfirmOptions } from './ConfirmSheet'

const options: ConfirmOptions = { title: '¿Borrar este partido?', description: 'Se recalcularán las medias.', confirmLabel: 'Borrar partido' }

describe('confirmation controller', () => {
  it('resolves true when confirmed and false when cancelled', async () => {
    const shown: Array<ConfirmOptions | null> = []
    const controller = createConfirmController((request) => shown.push(request))
    const accepted = controller.confirm(options)
    expect(shown.at(-1)).toEqual(options)
    controller.settle(true)
    await expect(accepted).resolves.toBe(true)
    expect(shown.at(-1)).toBeNull()
    const declined = controller.confirm(options)
    controller.settle(false)
    await expect(declined).resolves.toBe(false)
  })

  it('cancels a pending confirmation when a new one replaces it', async () => {
    const controller = createConfirmController(() => undefined)
    const first = controller.confirm(options)
    const second = controller.confirm({ ...options, title: 'Otra' })
    await expect(first).resolves.toBe(false)
    controller.settle(true)
    await expect(second).resolves.toBe(true)
  })

  it('settling with nothing pending is harmless', () => {
    expect(() => createConfirmController(() => undefined).settle(true)).not.toThrow()
  })
})

describe('confirmation sheet', () => {
  const html = renderToStaticMarkup(<ConfirmSheet {...options} destructive onResolve={() => undefined} />)

  it('is an accessible alert dialog with a title and description', () => {
    expect(html).toContain('role="alertdialog"')
    expect(html).toContain('aria-modal="true"')
    expect(html).toMatch(/aria-labelledby="([^"]+)"/)
    expect(html).toMatch(/aria-describedby="([^"]+)"/)
    expect(html).toContain('¿Borrar este partido?')
    expect(html).toContain('Se recalcularán las medias.')
  })

  it('focuses the safe option and styles the destructive one as danger', () => {
    expect(html).toMatch(/<button[^>]*autoFocus[^>]*>Cancelar<\/button>|<button[^>]*>Cancelar<\/button>/)
    expect(html).toMatch(/class="[^"]*danger-button[^"]*"[^>]*>Borrar partido<\/button>/)
    expect(html).toContain('sheet-grab')
  })

  it('does not style a non-destructive confirmation as danger', () => {
    const plain = renderToStaticMarkup(<ConfirmSheet {...options} onResolve={() => undefined} />)
    expect(plain).not.toContain('danger-button')
  })
})

describe('native confirmation dialogs', () => {
  const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

  it('are never used: every confirmation goes through the branded sheet', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    const offenders = Object.entries(sources).filter(([, source]) => /\b(window|globalThis)\.confirm\(/.test(source)).map(([path]) => path)
    expect(offenders).toEqual([])
  })

  it('every sheet or modal registers with the back gesture and swipe (useSheet or useBackLayer)', () => {
    const offenders = Object.entries(sources)
      .filter(([path]) => path.endsWith('.tsx'))
      .filter(([, source]) => /className="modal-backdrop"|\.showModal\(/.test(source) && !/\buse(Sheet|BackLayer)\b[<(]/.test(source))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })
})
