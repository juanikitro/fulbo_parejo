(() => {
  try {
    const preference = localStorage.getItem('fulbo-parejo-theme-preference')
    const theme = preference === 'dark' || (preference !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    // Keep in sync with src/lib/themeColor.ts. A forced theme overrides the media-specific metas too.
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', theme === 'dark' ? '#08100b' : '#0d4c36'))
  } catch { /* Use the light default when browser storage is unavailable. */ }
})()
