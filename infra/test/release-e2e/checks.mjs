import assert from 'node:assert/strict'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const fixture = dirname(fileURLToPath(import.meta.url))
const id = (kind, digit) => `${kind}0000000-0000-0000-0000-00000000000${digit}`

async function smoke(origin, apiKey, { checkDirectory }) {
  const request = (path, { token, body, headers, method } = {}) => fetch(origin + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { apikey: apiKey, 'Accept-Profile': 'fulbo_parejo', 'Content-Profile': 'fulbo_parejo',
      ...(token && { authorization: 'Bearer ' + token }),
      ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  async function json(response, status, label) {
    // Never print response bodies, headers, or token-bearing values on failure.
    assert.equal(response.status, status, label)
    return response.json()
  }
  const start = await request('/__fixture')
  assert.equal(start.status, 200, 'fixture login page')
  assert.equal(start.headers.get('referrer-policy'), 'same-origin', 'browser form keeps a same-origin Origin header')
  assert.ok((await start.text()).includes('Synthetic release fixture'), 'fixture login page title')
  const html = await request('/')
  assert.equal(html.status, 200, 'compiled web app served by Caddy')
  const entry = (await html.text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
  assert.ok(entry, 'compiled app entry path')
  const asset = await request(entry)
  assert.equal(asset.status, 200, 'compiled JavaScript is served')
  assert.ok(asset.headers.get('content-type')?.includes('javascript'), 'app entry is not SPA fallback HTML')
  await asset.arrayBuffer()

  assert.equal((await request('/__fixture/player', { method: 'POST' })).status, 403, 'no origin, no fixture login')
  assert.equal((await request('/__fixture/player', { method: 'POST', headers: { origin: 'http://invalid.test' } })).status, 403, 'foreign origin cannot mint')
  const tokens = {}
  for (const actor of ['owner', 'technical', 'player', 'outsider']) {
    const login = await fetch(origin + '/__fixture/' + actor, {
      method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      redirect: 'manual', signal: AbortSignal.timeout(8000),
    })
    assert.equal(login.status, 303, 'same-origin synthetic session')
    const fragment = login.headers.get('location')?.match(/^\/#(.*)$/)?.[1]
    assert.ok(fragment, 'session only in a relative redirect fragment')
    tokens[actor] = new URLSearchParams(fragment).get('access_token')
    assert.ok(tokens[actor], 'fixture issued bearer')
    const user = await json(await request('/auth/v1/user', { token: tokens[actor] }), 200, 'Auth user lookup')
    assert.ok(user.id === id(1, ['owner', 'technical', 'player', 'outsider'].indexOf(actor) + 1), 'identity matches fixture role')
  }
  const first = id(2, 1)
  const second = id(2, 2)
  const rpc = (name, token, roster) => request('/rest/v1/rpc/' + name, { token, body: { p_roster_id: roster } })
  for (const [actor, role] of [['owner', 'owner'], ['technical', 'technical'], ['player', 'player'], ['outsider', null]]) {
    assert.equal(await json(await rpc('get_roster_role', tokens[actor], first), 200, 'PostgREST role RPC'), role)
  }
  assert.equal(await json(await rpc('get_roster_role', tokens.player, second), 200, 'role is roster-scoped'), 'owner')

  const rated = (token, roster) => request('/rest/v1/players?select=id,base_rating,learned_rating&roster_id=eq.' + roster, { token })
  const [ownerRows, technicalRows, playerRows, otherRows] = await Promise.all([
    rated(tokens.owner, first), rated(tokens.technical, first), rated(tokens.player, first), rated(tokens.player, second),
  ].map(async (response) => json(await response, 200, 'rated rows respect authenticated role')))
  assert.ok(ownerRows.some((row) => row.id === id(3, 1) && row.base_rating === 6 && row.learned_rating === 7))
  assert.deepEqual(technicalRows.toSorted((a, b) => a.id.localeCompare(b.id)), ownerRows.toSorted((a, b) => a.id.localeCompare(b.id)))
  assert.deepEqual(playerRows, [])
  assert.ok(otherRows.some((row) => row.id === id(3, 4)))
  const catalog = await json(await rpc('proposal_roster_catalog', tokens.player, first), 200, 'restricted catalog')
  assert.ok(catalog.some((row) => row.id === id(3, 1)))
  assert.ok(!catalog.some((row) => [id(3, 3), id(3, 4)].includes(row.id)), 'restricted catalog omits archived and foreign rows')
  // Check in boolean form so a privacy regression cannot print unexpected fields.
  assert.ok(catalog.every((row) => Object.keys(row).sort().join(',') === 'color,icon,id,name,preferred_position'), 'catalog wire allowlist')

  const playerIds = [id(3, 1), id(3, 2)]
  const proposal = (token) => request('/functions/v1/match-proposals', { token, body: { rosterId: first, playerIds } })
  const result = await json(await proposal(tokens.player), 200, 'catalog actor can invoke the real private match service')
  assert.ok(Object.keys(result).sort().join(',') === 'teamOne,teamTwo,unassigned', 'proposal wire allowlist')
  assert.ok(Array.isArray(result.teamOne) && Array.isArray(result.teamTwo) &&
    [...result.teamOne, ...result.teamTwo].sort().join(',') === playerIds.join(',') && result.unassigned === null, 'only selected IDs, exactly once')
  assert.equal((await proposal(tokens.outsider)).status, 403, 'outsider cannot build a proposal')
  assert.equal((await proposal('invalid.fixture.token')).status, 401, 'invalid bearer rejected by private service')
  console.log('PASS: compiled app, local sessions, role-scoped PostgREST, redacted private proposal and denials')

  const metrics = (token, action = 'summary', fields = {}) => request('/functions/v1/admin-metrics', {
    token, body: { action, preset: 'all', ...fields },
  })
  for (const [token, status] of [[undefined, 401], [tokens.owner, 403], [tokens.technical, 403],
    [tokens.player, 403], [tokens.outsider, 403]]) {
    const denial = await json(await metrics(token), status, 'admin metrics authorization')
    assert.ok(Object.keys(denial).join(',') === 'message' && typeof denial.message === 'string' &&
      !denial.message.includes('@') && !denial.message.includes('fixture'), 'denial contains only a public message')
  }
  const adminLogin = await fetch(origin + '/__fixture/superadmin', {
    method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
    redirect: 'manual', signal: AbortSignal.timeout(8000),
  })
  assert.equal(adminLogin.status, 303, 'synthetic superadmin login')
  const admin = new URLSearchParams(adminLogin.headers.get('location')?.match(/^\/#(.*)$/)?.[1]).get('access_token')
  assert.ok(admin, 'fixture issued superadmin actor bearer')
  const access = await json(await metrics(admin, 'access'), 200, 'admin access')
  assert.ok(access.isAdmin === true && access.role === 'superadmin')
  const summary = await json(await metrics(admin), 200, 'admin aggregate through the real handler')
  assert.ok(summary.kpis?.registeredUsers === 5 && summary.kpis?.rosters === 2 &&
    summary.kpis?.activePlayers === 8 && summary.kpis?.completedMatches === 1, 'aggregate matches the fresh synthetic dataset')
  assert.ok(!/@fixture\.invalid|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.test(JSON.stringify(summary)),
    'aggregate does not include emails or synthetic identifiers')
  assert.equal((await request('/auth/v1/admin/users', { token: admin })).status, 404, 'Auth admin route not exposed to web')
  console.log('PASS: admin denies unauthenticated and ordinary actors; synthetic superadmin reads aggregate via Caddy')

  if (!checkDirectory) {
    console.log('SKIP: admin directory smoke is for the integrated candidate, not the metrics-only overlay')
    return
  }
  const rosters = { resource: 'rosters', page: 1 }
  const firstRoster = { ...rosters, id: first }
  for (const [action, fields] of [['directory', rosters], ['directory-detail', firstRoster]]) {
    const denied = await json(await metrics(tokens.owner, action, fields), 403, 'ordinary owner denied admin directory')
    assert.ok(Object.keys(denied).join(',') === 'message' && typeof denied.message === 'string' &&
      !/@|fixture|roster|\b[0-9a-f]{8}-/i.test(denied.message), 'directory denial is redacted')
  }
  const directory = await json(await metrics(admin, 'directory', rosters), 200, 'superadmin roster directory')
  assert.ok(directory.page === 1 && directory.hasMore === false && directory.items?.length === 2 &&
    directory.items.some((row) => row.id === first && row.name === 'First roster' && row.owner === 'owner') &&
    directory.items.some((row) => row.id === second && row.name === 'Second roster' && row.owner === 'player'),
  'directory resolves both synthetic owner labels')
  const detail = await json(await metrics(admin, 'directory-detail', firstRoster), 200, 'superadmin roster detail')
  assert.ok(detail.title === 'First roster' &&
    detail.groups?.some((group) => group.kind === 'owner' && group.items[0]?.label === 'owner') &&
    detail.groups?.some((group) => group.kind === 'staff' && group.items.some((item) => item.label === 'technical')) &&
    detail.groups?.some((group) => group.kind === 'players' && group.items.some((item) => item.label === 'Ada')),
  'roster detail resolves synthetic owner and staff without showing raw Auth responses')
  const missing = await json(await metrics(admin, 'directory-detail', { resource: 'users', id: id(1, 9) }),
    404, 'unknown synthetic user is not found, not an Auth parse failure')
  assert.ok(Object.keys(missing).join(',') === 'code' && missing.code === 'not_found', 'missing user returns the directory error contract')
  assert.equal((await request('/auth/v1/admin/users/' + id(1, 1), { token: admin })).status, 404,
    'Auth admin user lookup is not exposed to web')
  console.log('PASS: admin directory lists and resolves synthetic roster detail; ordinary owner is denied')
}

const [rev, mode = '--smoke', overlay, metricsRev, extra] = process.argv.slice(2)
const sha = /^[0-9a-f]{40}$/
if (!sha.test(rev ?? '') || !['--smoke', '--browser'].includes(mode) || extra ||
    (overlay !== undefined && (overlay !== '--metrics-ref' || !sha.test(metricsRev ?? ''))) ||
    (mode === '--browser' && !process.stdin.isTTY)) {
  throw new Error('Usage: node infra/test/release-e2e/checks.mjs <full local commit SHA> [--smoke|--browser] [--metrics-ref <full local commit SHA>]')
}
const project = 'fulbo-e2e-' + randomUUID()
const marker = 'fulbo.fixture.owner'
const images = { proposal: 'match-proposals', metrics: 'metrics' }
const imageTag = (service) => project + ':' + service
const root = realpathSync(tmpdir())
const scratch = mkdtempSync(join(root, 'fulbo-release-e2e-'))
const source = join(scratch, 'source')
const emptyEnv = join(scratch, 'empty.env')
const fresh = () => randomBytes(32).toString('hex')
const jwtKey = fresh()
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const claims = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({
  role: 'service_role', exp: Math.floor(Date.now() / 1000) + 4 * 3600,
})
const serviceToken = claims + '.' + createHmac('sha256', jwtKey).update(claims).digest('base64url')
const keys = {
  FIXTURE_POSTGRES: fresh(), FIXTURE_REST: fresh(), FIXTURE_PROPOSAL: fresh(),
  FIXTURE_JWT: jwtKey, FIXTURE_ANON: fresh(), FIXTURE_SERVICE: serviceToken,
}
const env = {
  ...process.env,
  FIXTURE_SOURCE: source.replaceAll('\\', '/'),
  FIXTURE_PROPOSAL_IMAGE: imageTag('proposal'),
  FIXTURE_METRICS_IMAGE: imageTag('metrics'),
  ...keys,
}
// Avoid ambient provider routing/credentials, and do not let Compose discover any .env file.
for (const key of Object.keys(env)) {
  if (/^(COMPOSE_|DOCKER_(HOST|CONTEXT|TLS|CERT_PATH|CONFIG))/.test(key)) delete env[key]
}
const composeArgs = ['compose', '--env-file', emptyEnv, '-f', join(fixture, 'compose.yml'), '-p', project]
const label = 'com.docker.compose.project=' + project
const context = ['--context', 'desktop-linux']
const safeOutput = (value) => Object.values(keys).reduce((text, key) => text.replaceAll(key, '[fixture value]'), value)
function run(command, args, { input, optional = false, phase = command } = {}) {
  const result = spawnSync(command, args, { env, encoding: 'utf8', input, timeout: 240_000, maxBuffer: 16 * 1024 * 1024 })
  if (result.status === 0) return result.stdout.trim()
  if (optional) return undefined
  // Command output may include temporary synthetic passwords; redact and bound it.
  throw new Error(phase + ' failed (' + (result.status ?? result.error?.code ?? 'unknown') + ')' +
    (result.stderr && !phase.startsWith('PG17') ? ': ' + safeOutput(result.stderr).trim().slice(-1500) : ''))
}
const docker = (args, options) => run('docker', [...context, ...args], options)
const compose = (args, options) => docker([...composeArgs, ...args], options)
const lines = (value) => value ? value.split(/\r?\n/) : []
const containerIds = () => lines(docker(['ps', '-aq', '--no-trunc', '--filter', 'label=' + label]))
const networkIds = () => lines(docker(['network', 'ls', '-q', '--no-trunc', '--filter', 'label=' + label]))
const ownership = []
function record() {
  const state = { project, worktree: process.cwd(), runnerPid: process.pid,
    runnerStartedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    sourceCommit: rev, metricsCommit: metricsRev ?? rev, context: 'desktop-linux',
    purpose: 'Temporary synthetic release fixture', containers: containerIds(), networks: networkIds(),
    images: Object.fromEntries(Object.keys(images).map((service) => [
      imageTag(service), docker(['image', 'inspect', '-f', '{{.Id}}', imageTag(service)], { optional: true }) ?? null,
    ])),
    teardown: 'Runner finally: verify and remove the recorded exact IDs; no prune or global shutdown' }
  ownership[0] = state
  writeFileSync(join(scratch, 'owner.json'), JSON.stringify(state, null, 2))
  return state
}
const read = (path) => readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
function installSchema() {
  const migrationDir = join(source, 'supabase/migrations')
  const files = readdirSync(migrationDir).filter((file) => /^\d{14}_.+\.sql$/.test(file)).sort()
  const reference = join(source, 'infra/test/roster-roles')
  const migrations = files.map((file) => {
    let sql = read(join(migrationDir, file))
    if (file === '20260803183844_admin_metrics_access.sql') {
      // Keep the historical grant/migration intact, replacing only the seeded historical identity.
      const needle = /('[0-9a-f-]{36}'), 'superadmin'/g
      assert.equal([...sql.matchAll(needle)].length, 1, 'historical seed no longer has the expected single identity')
      sql = sql.replace(needle, "'50000000-0000-0000-0000-000000000001', 'superadmin'")
    }
    return `\\echo migration ${file}\nbegin;\n${sql}\ncommit;`
  })
  const sql = [
    '\\getenv rest_pass FIXTURE_REST', '\\getenv proposal_pass FIXTURE_PROPOSAL',
    read(join(reference, 'bootstrap.sql')), read(join(fixture, 'bootstrap.sql')), ...migrations,
    read(join(reference, 'seed.sql')), read(join(fixture, 'seed.sql')),
    "alter role fulbo_match_proposal login password :'proposal_pass';",
  ].join('\n')
  compose(['exec', '-T', 'db', 'sh', '-ec',
    'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -Xq -v ON_ERROR_STOP=1 -h 127.0.0.1 -U postgres'],
  { input: sql, phase: 'PG17 bootstrap/migrations/seed' })
  console.log(`PASS: applied ${files.length} ordered local PostgreSQL migrations and synthetic seed`)
}

function cleanup() {
  const state = record()
  for (const id of state.containers) {
    assert.ok(/^[0-9a-f]{64}$/.test(id))
    assert.equal(docker(['inspect', '-f', '{{index .Config.Labels "com.docker.compose.project"}}', id]), project)
    docker(['rm', '-f', id])
  }
  for (const id of state.networks) {
    assert.ok(/^[0-9a-f]{64}$/.test(id))
    assert.equal(docker(['network', 'inspect', '-f', '{{index .Labels "com.docker.compose.project"}}', id]), project)
    docker(['network', 'rm', id])
  }
  for (const [image, id] of Object.entries(state.images)) {
    if (!id) continue
    const owner = docker(['image', 'inspect', '-f', '{{index .Config.Labels "' + marker + '"}}', id])
    assert.equal(owner, project, 'never remove a non-fixture image')
    assert.equal(docker(['image', 'inspect', '-f', '{{.Id}}', image]), id)
    docker(['image', 'rm', image])
    assert.equal(docker(['image', 'inspect', '-f', '{{.Id}}', image], { optional: true }), undefined)
  }
  assert.deepEqual(containerIds(), [], 'fixture containers remained after teardown')
  assert.deepEqual(networkIds(), [], 'fixture network remained after teardown')
  const resolved = realpathSync(scratch)
  assert.match(relative(root, resolved), /^fulbo-release-e2e-[^\\/]+$/)
  rmSync(resolved, { recursive: true })
  console.log('Closed and verified all owned fixture containers and networks.')
}

const stop = new AbortController()
const cancel = () => stop.abort(new Error('Fixture cancelled'))
process.on('SIGINT', cancel)
process.on('SIGTERM', cancel)
try {
  assert.deepEqual(containerIds(), [], 'project name collision')
  assert.deepEqual(networkIds(), [], 'project network collision')
  for (const service of Object.keys(images)) {
    assert.equal(docker(['image', 'inspect', '-f', '{{.Id}}', imageTag(service)], { optional: true }), undefined, 'fixture image tag collision')
  }
  record()
  mkdirSync(source)
  mkdirSync(join(source, 'dist'))
  writeFileSync(emptyEnv, '')
  const archive = join(scratch, 'source.tar')
  const paths = ['src', 'public', 'package.json', 'package-lock.json', 'index.html', 'tsconfig.json', 'vite.config.ts',
    'infra/railway', 'supabase/migrations', 'infra/test/roster-roles']
  run('git', ['archive', '--format=tar', '-o', archive, rev, ...paths])
  run('tar', ['-xf', archive, '-C', source])
  if (metricsRev) {
    run('git', ['archive', '--format=tar', '-o', archive, metricsRev, 'infra/railway/admin-metrics.ts'])
    run('tar', ['-xf', archive, '-C', source])
    console.log('Standalone metrics source overlay: ' + metricsRev + ' (not an integrated candidate)')
  }
  rmSync(archive)
  copyFileSync(join(fixture, 'local-auth.mjs'), join(source, 'local-auth.mjs'))
  for (const tag of ['postgres:17-alpine', 'node:24-bookworm', 'denoland/deno:2.9.8', 'postgrest/postgrest:v12.2.12', 'caddy:2.10.2-alpine']) {
    docker(['image', 'inspect', '-f', '{{.Id}}', tag], { phase: 'required local image ' + tag })
  }
  console.log(`Building local fixture for ${rev}; dependency fetches use public npm only. Owner ledger: ${join(scratch, 'owner.json')}`)
  for (const [service, dockerfile] of Object.entries(images)) {
    docker(['build', '--pull=false', '--label', marker + '=' + project, '-t', imageTag(service),
      '-f', join(source, 'infra/railway/Dockerfile.' + dockerfile), source], { phase: 'candidate ' + service + ' image build' })
    record()
  }
  compose(['up', '-d', '--pull', 'never', '--wait', '--wait-timeout', '45', 'db'])
  record()
  installSchema()
  compose(['up', '-d', '--pull', 'never', 'rest', 'auth', 'proposal', 'metrics', 'api', 'web'], { phase: 'fixture HTTP services startup' })
  record()
  const webId = compose(['ps', '-q', 'web'])
  const webPorts = JSON.parse(docker(['inspect', '-f', '{{json .NetworkSettings.Ports}}', webId]))
  const [listener] = webPorts['8080/tcp'] ?? []
  assert.ok(webPorts['8080/tcp']?.length === 1 && listener.HostIp === '127.0.0.1' &&
    /^[1-9]\d{0,4}$/.test(listener.HostPort), 'fixture web gateway must have exactly one ephemeral loopback binding')
  for (const other of containerIds().filter((id) => !id.startsWith(webId))) {
    const privatePorts = JSON.parse(docker(['inspect', '-f', '{{json .NetworkSettings.Ports}}', other]))
    assert.ok(Object.values(privatePorts ?? {}).every((binding) => binding === null), 'private services must not publish any ports')
  }
  const published = listener.HostIp + ':' + listener.HostPort
  const origin = 'http://' + published
  // The short-lived builder is isolated from the fixture and uses the archived source only.
  docker(['run', '--rm', '--pull', 'never', '--label', label, '--cidfile', join(scratch, 'builder.id'),
    '--mount', 'type=bind,source=' + source + ',target=/app', '-w', '/app',
    '-e', 'VITE_SUPABASE_URL=' + origin, '-e', 'VITE_SITE_URL=' + origin, '-e', 'VITE_SUPABASE_PUBLISHABLE_KEY=' + env.FIXTURE_ANON,
    'node:24-bookworm', 'sh', '-ec', 'npm ci --no-audit --no-fund && npm run build'], { phase: 'candidate web build' })
  for (let attempt = 0; ; attempt++) {
    stop.signal.throwIfAborted()
    try {
      const ready = await fetch(origin + '/rest/v1/', {
        headers: { apikey: env.FIXTURE_ANON }, signal: AbortSignal.timeout(1500),
      })
      await ready.body?.cancel()
      if (ready.ok) break
    } catch { /* Allow only a bounded startup window. */ }
    if (attempt === 29) throw new Error('PostgREST through loopback Caddy never became ready')
    await delay(500, undefined, { signal: stop.signal })
  }
  await smoke(origin, env.FIXTURE_ANON, { checkDirectory: !metricsRev })
  if (mode === '--browser') {
    console.log(`Fixture: ${origin}/__fixture\nAfter closing your Orca tabs, press Enter here to tear down.`)
    const terminal = createInterface({ input: process.stdin, output: process.stdout })
    try { await terminal.question('', { signal: stop.signal }) }
    finally { terminal.close() }
  }
} catch (error) {
  console.error(safeOutput(error.message))
  process.exitCode = 1
} finally {
  try {
    if (ownership.length) cleanup()
    else rmSync(scratch)
  } catch {
    console.error(`Fixture cleanup incomplete; preserve and inspect the ownership ledger: ${join(scratch, 'owner.json')}`)
    process.exitCode = 1
  }
}
