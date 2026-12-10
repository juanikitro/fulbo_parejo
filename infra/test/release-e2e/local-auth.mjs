// Synthetic actors only. This service must remain on the private fixture network.
import { createHmac, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const secret = process.env.FIXTURE_JWT
if (!/^[a-f0-9]{64}$/.test(secret ?? '')) throw new Error('Fixture requires a fresh 256-bit signing key')
const serviceKey = process.env.FIXTURE_SERVICE
if (serviceKey?.split('.').length !== 3) throw new Error('Fixture requires a private service token')
const ttl = 600
const actors = new Map(['owner', 'technical', 'player', 'outsider', 'superadmin'].map((name, index) => [name, {
  id: name === 'superadmin'
    ? '50000000-0000-0000-0000-000000000001'
    : '10000000-0000-0000-0000-00000000000' + (index + 1),
  aud: 'authenticated', role: 'authenticated',
  email: `${name}@fixture.invalid`, user_metadata: { name }, app_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
}]))
const actorsById = new Map([...actors.values()].map((actor) => [actor.id, actor]))
const page = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Synthetic release fixture</title>
<main><h1>Synthetic release fixture</h1><p>Local actors only. No Google account is used.</p>
${[...actors.keys()].map((actor) => `<form method="post" action="/__fixture/${actor}"><button>${actor}</button></form>`).join('')}
</main></html>`
const access = new Map()
const refresh = new Map()
const now = () => Math.floor(Date.now() / 1000)
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

function issue(user) {
  const exp = now() + ttl
  const payload = encode({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp, iat: now(),
    jti: randomBytes(16).toString('hex') })
  const signed = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + payload
  const token = signed + '.' + createHmac('sha256', secret).update(signed).digest('base64url')
  const refreshToken = randomBytes(32).toString('hex')
  const session = { access_token: token, refresh_token: refreshToken, expires_at: exp, expires_in: ttl, token_type: 'bearer', user }
  for (const [oldToken, old] of access) if (old.expires_at <= now()) access.delete(oldToken)
  access.set(token, session)
  refresh.set(refreshToken, session)
  return session
}

function revoke(session) {
  access.delete(session.access_token)
  refresh.delete(session.refresh_token)
}

async function refreshRequest(req) {
  let input = ''
  for await (const chunk of req) {
    input += chunk
    if (input.length > 2048) return undefined
  }
  return refresh.get(JSON.parse(input).refresh_token)
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://fixture.invalid')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'")
  const json = (body, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  const deny = () => json({ message: 'Invalid fixture session' }, 401)
  const session = access.get(req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1])
  const valid = session && session.expires_at > now()
  const actor = url.pathname.startsWith('/__fixture/') ? actors.get(url.pathname.slice('/__fixture/'.length)) : undefined
  if (req.method === 'GET' && ['/__fixture', '/authorize'].includes(url.pathname)) {
    // Never follow redirect_to, even if it was supplied by the actual client.
    // Keep the same-origin form POST's Origin; no-referrer can turn it into null.
    res.setHeader('Referrer-Policy', 'same-origin')
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page)
  } else if (req.method === 'POST' && actor) {
    // Forms may be reached only through Caddy's loopback host. Reject CSRF and rebinding.
    const host = req.headers.host
    if (!/^127\.0\.0\.1:\d{1,5}$/.test(host ?? '') || req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/x-www-form-urlencoded') {
      return res.writeHead(403).end()
    }
    const { user: _user, ...fields } = issue(actor)
    res.writeHead(303, { location: '/#' + new URLSearchParams({ ...fields, type: 'signup' }) }).end()
  } else if (req.method === 'GET' && url.pathname === '/user') {
    if (!valid) return deny()
    json(session.user)
  } else if (req.method === 'GET' && (url.pathname === '/admin/users' || url.pathname.startsWith('/admin/users/'))) {
    // Candidate Auth SDK calls this via private Caddy only, not from the browser.
    if (req.headers.authorization !== 'Bearer ' + serviceKey || req.headers.apikey !== serviceKey) return deny()
    if (url.pathname !== '/admin/users') {
      const user = actorsById.get(url.pathname.slice('/admin/users/'.length))
      return user ? json(user) : json({ message: 'User not found' }, 404)
    }
    const pageNumber = Number(url.searchParams.get('page') ?? '1')
    const pageSize = Number(url.searchParams.get('per_page') ?? '100')
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || !Number.isSafeInteger(pageSize) ||
        pageSize < 1 || pageSize > 100) return json({ message: 'Invalid pagination' }, 400)
    const users = [...actors.values()]
    res.setHeader('X-Total-Count', users.length)
    json({ users: users.slice((pageNumber - 1) * pageSize, pageNumber * pageSize), aud: 'authenticated' })
  } else if (req.method === 'POST' && url.pathname === '/logout') {
    if (!valid) return deny()
    revoke(session)
    res.writeHead(204).end()
  } else if (req.method === 'POST' && url.pathname === '/token' && url.searchParams.get('grant_type') === 'refresh_token') {
    const old = await refreshRequest(req).catch(() => undefined)
    if (!old) return deny()
    revoke(old)
    json(issue(old.user))
  } else if (req.method === 'GET' && url.pathname === '/health') {
    json({ fixture: true })
  } else {
    res.writeHead(404).end()
  }
}).listen(9999, '0.0.0.0')
