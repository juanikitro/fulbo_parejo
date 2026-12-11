import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { publicMatchOgDescription, publicMatchOgTitle, publicMatchRobots, publicMatchShellHtml } from './publicMatchOg'

it('derives the /partido shell from index.html with match share tags and nothing else changed', () => {
  const index = readFileSync('index.html', 'utf8')
  const shell = publicMatchShellHtml(index)
  expect(shell).toContain(`<meta property="og:title" content="${publicMatchOgTitle}" />`)
  expect(shell).toContain(`<meta name="twitter:title" content="${publicMatchOgTitle}" />`)
  expect(shell).toContain(`<meta property="og:description" content="${publicMatchOgDescription}" />`)
  expect(shell).toContain(`<title>${publicMatchOgTitle}</title>`)
  expect(shell).toContain('<script type="module" src="/src/main.tsx"></script>')
  expect(shell).toContain(publicMatchRobots)
  expect(index).not.toContain('noindex')
  expect(shell.split('\n').length).toBe(index.split('\n').length + 1)
  expect(() => publicMatchShellHtml('<html></html>')).toThrow('og:title')
})
