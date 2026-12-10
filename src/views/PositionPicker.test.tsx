import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { PositionPicker } from './PositionPicker'

it('renders primary and secondary positions as the same horizontal button picker', () => {
  const primary = renderToStaticMarkup(<PositionPicker label="Posición preferida" value="DFI" onChange={() => {}} />)
  const secondary = renderToStaticMarkup(<PositionPicker label="Posición secundaria" value="MC" excluded="DFI" onChange={() => {}} />)
  expect(secondary).toContain('class="position-picker"')
  expect(secondary).toContain('aria-label="Posición secundaria"')
  expect(secondary).toContain('aria-pressed="true"')
  expect(secondary).not.toContain('aria-label="Usar DFI:')
  expect(primary).toContain('class="position-picker"')
})
