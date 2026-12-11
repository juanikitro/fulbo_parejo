// The web service is static (Caddy), so a per-match Open Graph title would need server rendering.
// Instead the build emits partido.html: the same app shell with match-oriented share tags, served
// for /partido/* (infra/railway/Caddyfile.web). The venue/time travel in the share text instead.
export const publicMatchOgTitle = 'Así quedaron los equipos · Fulbo Parejo'
// Shared match pages are private-by-link: search engines must not index them.
export const publicMatchRobots = '<meta name="robots" content="noindex, nofollow" />'
export const publicMatchOgDescription = 'Mirá los equipos, la cancha y la lectura del partido. Armá el partido de tu grupo en Fulbo Parejo.'

export function publicMatchShellHtml(indexHtml: string) {
  const replaceContent = (html: string, attribute: string, name: string, value: string) => {
    const tag = new RegExp(`(<meta ${attribute}="${name}" content=")[^"]*(")`)
    if (!tag.test(html)) throw new Error(`index.html is missing the ${name} share tag`)
    return html.replace(tag, `$1${value}$2`)
  }
  let html = indexHtml.replace(/<title>[^<]*<\/title>/, `<title>${publicMatchOgTitle}</title>\n    ${publicMatchRobots}`)
  for (const [attribute, name, value] of [
    ['property', 'og:title', publicMatchOgTitle],
    ['name', 'twitter:title', publicMatchOgTitle],
    ['property', 'og:description', publicMatchOgDescription],
    ['name', 'twitter:description', publicMatchOgDescription],
    ['name', 'description', publicMatchOgDescription],
  ] as const) html = replaceContent(html, attribute, name, value)
  return html
}
