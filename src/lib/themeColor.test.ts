import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { applyThemeColor, themeColors } from './themeColor'

it('updates every theme-color meta with the resolved theme colour', () => {
  const metas = [{ content: 'a' }, { content: 'b' }]
  applyThemeColor({ querySelectorAll: () => metas }, 'dark')
  expect(metas.map(({ content }) => content)).toEqual([themeColors.dark, themeColors.dark])
  applyThemeColor({ querySelectorAll: () => metas }, 'light')
  expect(metas.map(({ content }) => content)).toEqual([themeColors.light, themeColors.light])
})

const cssSource = readFileSync(new URL('../app.css', import.meta.url), 'utf8')

it('uses the dark background token as the dark theme colour', () => {
  expect(cssSource).toMatch(new RegExp(`html\\[data-theme='dark'\\] \\{\\s*--fp-bg: ${themeColors.dark};`))
})
