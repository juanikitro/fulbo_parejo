/** Browser/TWA chrome colours. `dark` is the dark `--fp-bg` token; `public/theme-bootstrap.js`, `index.html` and `android/twa-manifest.json` repeat the values. */
export const themeColors = { light: '#0d4c36', dark: '#08100b' } as const

type MetaLike = { content: string }

/** Points every `<meta name="theme-color">` (including the media-specific ones) at the resolved theme. */
export function applyThemeColor(doc: { querySelectorAll: (selector: string) => Iterable<MetaLike> }, theme: 'light' | 'dark') {
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) meta.content = themeColors[theme]
}
