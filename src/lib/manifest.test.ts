import { expect, it } from 'vitest'
import manifestSource from '../../public/manifest.webmanifest?raw'
import indexHtml from '../../index.html?raw'
import twaSource from '../../android/twa-manifest.json?raw'
import { themeColors } from './themeColor'

type Icon = { src: string; sizes: string; type: string; purpose?: string }
const publicFiles = Object.keys(import.meta.glob('../../public/*.png', { query: '?url' }))
const manifest = JSON.parse(manifestSource) as Record<string, unknown> & { icons: Icon[] }

it('declares the fields Play and Bubblewrap read', () => {
  expect(manifest).toMatchObject({ id: '/', name: 'Fulbo Parejo', short_name: 'Fulbo Parejo', start_url: '/', scope: '/', display: 'standalone' })
  expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i)
  expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i)
})

it('ships 512 any and 512 maskable icons that exist on disk', () => {
  for (const purpose of ['any', 'maskable']) {
    const icon = manifest.icons.find((item) => item.sizes === '512x512' && item.purpose === purpose)
    expect(icon, `512 ${purpose} icon`).toBeDefined()
    expect(icon!.type).toBe('image/png')
  }
  for (const icon of manifest.icons) expect(publicFiles, icon.src).toContain(`../../public${icon.src}`)
})

it('keeps maskable icons separate from any icons', () => {
  expect(manifest.icons.some((icon) => /\bany\b/.test(icon.purpose ?? '') && /\bmaskable\b/.test(icon.purpose ?? ''))).toBe(false)
})

type Shortcut = { name: string; short_name: string; url: string; icons: Icon[] }
const withShortcuts = manifest as unknown as { shortcuts: Shortcut[]; share_target: { action: string; method: string; params: Record<string, string> } }
const sameOrigin = (url: string) => new URL(url, 'https://fulbo.test').origin === 'https://fulbo.test'

it('declares launcher shortcuts that stay on the same origin and have icons on disk', () => {
  expect(withShortcuts.shortcuts.map(({ name }) => name)).toEqual(['Nuevo partido', 'Cargar resultado', 'Plantel'])
  for (const shortcut of withShortcuts.shortcuts) {
    expect(sameOrigin(shortcut.url), shortcut.url).toBe(true)
    expect(shortcut.url.startsWith('/'), shortcut.url).toBe(true)
    for (const icon of shortcut.icons) expect(publicFiles, icon.src).toContain(`../../public${icon.src}`)
  }
})

it('declares a GET share target on the app root that stays on the same origin', () => {
  const { action, method, params } = withShortcuts.share_target
  expect(sameOrigin(action)).toBe(true)
  expect(method).toBe('GET')
  expect(params).toEqual({ title: 'share_title', text: 'share_text', url: 'share_url' })
})

it('declares the install metadata Play and launchers read', () => {
  expect(manifest).toMatchObject({
    categories: ['sports', 'lifestyle', 'utilities'],
    orientation: 'portrait',
    display_override: ['standalone'],
    launch_handler: { client_mode: 'navigate-existing' },
  })
})

const screenshotFiles = Object.keys(import.meta.glob('../../public/screenshots/*.png', { query: '?url' }))

it('ships narrow screenshots for the richer install sheet, each on disk', () => {
  const shots = manifest.screenshots as { src: string; sizes: string; form_factor: string; label: string }[]
  expect(shots.length).toBeGreaterThanOrEqual(2)
  for (const shot of shots) {
    expect(shot).toMatchObject({ type: 'image/png', form_factor: 'narrow' })
    expect(shot.sizes).toMatch(/^\d+x\d+$/)
    expect(shot.label.length).toBeGreaterThan(0)
    expect(screenshotFiles).toContain(`../../public${shot.src}`)
  }
})

it('declares light and dark theme colours and a keyboard-resizing viewport', () => {
  const metas = [...indexHtml.matchAll(/<meta name="theme-color"[^>]*>/g)].map(([tag]) => tag)
  expect(metas.some((tag) => tag.includes('media="(prefers-color-scheme: light)"') && tag.includes(`content="${themeColors.light}"`))).toBe(true)
  expect(metas.some((tag) => tag.includes('media="(prefers-color-scheme: dark)"') && tag.includes(`content="${themeColors.dark}"`))).toBe(true)
  expect(indexHtml).toMatch(/<meta name="viewport"[^>]*interactive-widget=resizes-content/)
})

it('keeps the TWA dark colours and orientation in sync with the web app', () => {
  const twa = JSON.parse(twaSource) as Record<string, string>
  for (const key of ['themeColorDark', 'navigationColorDark', 'navigationDividerColorDark']) expect(twa[key], key).toBe(themeColors.dark)
  expect(twa.orientation).toBe('portrait')
  expect(twa.themeColor).toBe(themeColors.light)
})
