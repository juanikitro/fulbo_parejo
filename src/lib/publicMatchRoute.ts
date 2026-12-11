// The public, login-free match page lives at /partido/<token> (128-bit lowercase hex).
const prefix = /^\/partido(?:\/|$)/
const tokenPath = /^\/partido\/([0-9a-f]{32})\/?$/

/** The token for a public match path, '' for a malformed /partido path, null for any other route. */
export function publicMatchToken(pathname: string): string | null {
  if (!prefix.test(pathname)) return null
  return tokenPath.exec(pathname)?.[1] ?? ''
}

export const publicMatchUrl = (origin: string, token: string) => new URL(`/partido/${token}`, origin).toString()
