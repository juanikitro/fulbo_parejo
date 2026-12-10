import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'

const origin = `http://127.0.0.1:${process.env.ADMIN_TEST_PORT ?? 18471}`
const key = process.env.ADMIN_TEST_ANON
const accounts = ['admin', 'owner', 'coach', 'ordinary']
const password = 'Local-only-fixture!23'
const email = (account) => `${account}@fixture.invalid`

function testJwt(role) {
  const encode = (input) => Buffer.from(JSON.stringify(input)).toString('base64url')
  const payload = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role, exp: Math.floor(Date.now() / 1000) + 43200 })}`
  const signature = createHmac('sha256', process.env.ADMIN_TEST_SECRET).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

async function post(path, body, token, apikey = key) {
  return fetch(origin + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { apikey, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(18000),
  })
}

async function login(account) {
  const response = await post('/auth/v1/token?grant_type=password', { email: email(account), password })
  assert.equal(response.status, 200, `fixture login: ${account}`)
  const { access_token } = await response.json()
  assert.ok(access_token)
  return access_token
}

const action = (actionName, token, fields = {}) => post('/functions/v1/admin-metrics', { action: actionName, ...fields }, token)
const redacted = (value) => assert.doesNotMatch(JSON.stringify(value), /fixture\.invalid|Synthetic secret|96\.31415|42\.98765|access_token/)
const filters = { preset: 'custom', from: '2026-08-01', to: '2026-08-06' }

if (process.argv[2] === 'key') {
  console.log(testJwt(process.argv[3]))
} else if (process.argv[2] === 'signup') {
  for (const account of accounts) {
    const result = await post('/auth/v1/signup', { email: email(account), password })
    assert.equal(result.status, 200, `fixture signup: ${account}`)
  }
} else {
  const tokens = Object.fromEntries(await Promise.all(accounts.map(async (account) => [account, await login(account)])))
  for (const [role, token, status] of [['anonymous', undefined, 401], ['invalid', 'not-a-user-token', 401], ['owner', tokens.owner, 403], ['coach', tokens.coach, 403], ['ordinary', tokens.ordinary, 403]]) {
    for (const name of ['access', 'summary', 'user-detail', 'roster-detail', 'match-detail']) {
      const response = await action(name, token, filters)
      assert.equal(response.status, status, `${role}/${name}`)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      const body = await response.json()
      assert.deepEqual(Object.keys(body), ['message'])
      redacted(body)
    }
  }

  if (process.argv[2] === 'directory') {
    for (const [role, token, status] of [['anonymous', undefined, 401], ['invalid', 'invalid', 401], ['owner', tokens.owner, 403], ['coach', tokens.coach, 403], ['ordinary', tokens.ordinary, 403]]) {
      for (const name of ['directory', 'directory-detail']) {
        const out = await action(name, token, { resource: 'matches', page: 1, id: '00000000-0000-4000-8000-000000000003' })
        assert.equal(out.status, status, `${role}/${name}`)
        redacted(await out.json())
      }
    }
    async function read(name, fields, status = 200) {
      const out = await action(name, tokens.admin, fields)
      assert.equal(out.status, status, `${name}/${fields.resource}`)
      assert.equal(out.headers.get('cache-control'), 'no-store')
      return out.json()
    }
    const users = await read('directory', { resource: 'users', page: 1 })
    assert.equal(users.items.length, 4)
    assert.deepEqual(Object.keys(users.items[0]).sort(), ['createdAt', 'email', 'id', 'lastSignInAt', 'name'])
    const coach = users.items.find(({ email: address }) => address === email('coach'))
    const coachDetail = await read('directory-detail', { resource: 'users', id: coach.id })
    assert.equal(coachDetail.groups[0].items[0].label, 'Synthetic secret roster')
    const first = await read('directory', { resource: 'rosters', page: 1 })
    const second = await read('directory', { resource: 'rosters', page: 2 })
    assert.equal(first.items.length, 8)
    assert.equal(first.hasMore, true)
    assert.equal(second.items.length, 3)
    assert.equal(second.hasMore, false)
    assert.equal(new Set([...first.items, ...second.items].map(({ id }) => id)).size, 11)
    const roster = await read('directory-detail', { resource: 'rosters', id: '00000000-0000-4000-8000-000000000001' })
    const positions = Object.fromEntries(roster.groups.find(({ kind }) => kind === 'players').items
      .map(({ label, position }) => [label, position]))
    assert.equal(positions['Synthetic secret player'], 'PO')
    assert.equal(positions.Cora, 'DFC')
    assert.equal(positions.Dana, 'MC')
    assert.equal(positions.Emi, 'DC')
    assert.doesNotMatch(JSON.stringify(roster), /96\.31415|learnedRating|elo_seed|token/i)
    const matches = await read('directory', { resource: 'matches', page: 1, status: 'completed', from: '2026-08-01', to: '2026-08-02' })
    assert.equal(matches.items.length, 1)
    const match = await read('directory-detail', { resource: 'matches', id: matches.items[0].id })
    assert.equal(match.groups[0].items[0].label, 'Synthetic secret player')
    assert.equal(match.groups[0].items[0].position, 'PO')
    assert.match(JSON.stringify(match), /42\.98765/)
    const invitations = await read('directory', { resource: 'invitations', status: 'accepted' })
    assert.equal(invitations.items.length, 1)
    assert.doesNotMatch(JSON.stringify(invitations), /token|fixture-token|accepted_by/i)
    await read('directory', { resource: 'rosters', page: 101 }, 400)
    await read('directory', { resource: 'matches', page: 1, from: '2026-02-31' }, 400)
    await read('directory-detail', { resource: 'users', id: 'invalid' }, 400)
    await read('directory-detail', { resource: 'rosters', id: '00000000-0000-4000-8000-000000009999' }, 404)
    console.log('PASS: four fixed-shape directories, 10 denials, bounded pages and allowlisted details')
    process.exit(0)
  }

  const access = await action('access', tokens.admin)
  assert.equal(access.status, 200)
  assert.deepEqual(await access.json(), { isAdmin: true, role: 'superadmin' })
  const response = await action('summary', tokens.admin, filters)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const summary = await response.json()
  redacted(summary)
  const overflow = process.argv[2] === 'overflow'
  assert.equal(response.status, overflow ? 503 : 200)
  if (overflow) {
    assert.deepEqual(Object.keys(summary), ['message'])
    console.log('PASS: truncated projection returns a redacted 503, never partial totals')
    process.exit(0)
  }
  assert.equal(summary.kpis.registeredUsers, 4)
  assert.equal(summary.kpis.rosters, 1)
  assert.equal(summary.kpis.activePlayers, 10)
  const wide = process.argv[2] === 'positions-wide'
  assert.deepEqual(summary.distributions.positions, [
    { position: 'goalkeeper', count: wide ? 1 : 2 }, { position: 'defender', count: wide ? 3 : 2 },
    { position: 'midfielder', count: wide ? 3 : 2 }, { position: 'forward', count: wide ? 3 : 2 },
  ])
  assert.equal(summary.distributions.withoutPosition, wide ? 0 : 2)
  assert.equal(summary.distributions.positions.reduce((total, { count }) => total + count, 0)
    + summary.distributions.withoutPosition, summary.kpis.activePlayers)
  assert.equal(summary.kpis.completedMatches, 1)
  assert.equal(summary.kpis.completionRate, 100)
  assert.equal(summary.distributions.performance.find(({ value }) => value === 0).count, 0)
  assert.equal(summary.series.find(({ date }) => date === '2026-08-04')?.completed, 1)
  assert.equal(summary.series.find(({ date }) => date === '2026-08-02')?.invitationsAccepted, 1)
  assert.ok(summary.definitions.some(({ kind }) => kind === 'unavailable'))

  const badRange = await action('summary', tokens.admin, { preset: 'custom', from: '2026-08-01', to: '2026-02-31' })
  assert.equal(badRange.status, 400)
  redacted(await badRange.json())
  console.log('PASS: 25 redacted denials, superadmin access, aggregate accuracy and custom range validation')
}
