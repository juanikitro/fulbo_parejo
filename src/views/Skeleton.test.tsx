import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { SkeletonRows } from './Skeleton'

it('renders skeleton rows as a busy status with a screen-reader label', () => {
  const html = renderToStaticMarkup(<SkeletonRows label="Cargando tu plantel…" rows={4} />)
  expect(html).toContain('role="status"')
  expect(html).toContain('aria-busy="true"')
  expect(html).toContain('<span class="sr-only">Cargando tu plantel…</span>')
  expect(html.match(/class="skeleton-row"/g)).toHaveLength(4)
})

it('hides the decorative rows from assistive tech and supports the panel variant', () => {
  const html = renderToStaticMarkup(<SkeletonRows label="Cargando…" panel />)
  expect(html).toContain('aria-hidden="true"')
  expect(html).toContain('class="panel skeleton-block"')
})
