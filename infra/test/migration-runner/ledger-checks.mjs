import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const image = process.argv[2]
assert.ok(image, 'usage: node ledger-checks.mjs <locally built migrations image>')
const context = spawnSync('docker', ['context', 'show'], { encoding: 'utf8' })
assert.equal(context.status, 0, context.stderr)
const prefix = ['--context', context.stdout.trim()]
const owner = 'fulbo-ledger-' + randomUUID()
const label = 'fulbo.migration-fixture=' + owner
const ids = []

function run(args, { input, fail = false } = {}) {
  const result = spawnSync('docker', [...prefix, ...args], {
    encoding: 'utf8', input, timeout: 195000, maxBuffer: 1024 * 1024,
  })
  assert.ifError(result.error)
  if (fail) assert.notEqual(result.status, 0, 'unexpected success: ' + args[0])
  else assert.equal(result.status, 0, result.stderr)
  return fail ? result.stderr : result.stdout.trim()
}

function launch(args) {
  const id = run(['run', '-d', '--rm', '--pull', 'never', '--label', label, ...args])
  assert.match(id, /^[0-9a-f]{64}$/)
  ids.push(id)
  return id
}

function stop(id) {
  assert.equal(run(['inspect', '-f', '{{index .Config.Labels "fulbo.migration-fixture"}}', id]), owner)
  run(['stop', id])
  // --rm removal finishes asynchronously after stop returns; wait up to 10 s for it.
  for (let attempt = 0; attempt < 50; attempt++) {
    const probe = spawnSync('docker', [...prefix, 'inspect', id], { encoding: 'utf8' })
    if (probe.status !== 0) {
      assert.match(probe.stderr, /no such (object|container)/i)
      return
    }
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 200)'])
  }
  assert.fail('fixture container was not removed: ' + id)
}

const cli = ['/app/infra/railway/migrate.py']
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const baseline = JSON.parse(read(join(root, 'infra/railway/migration-baseline.json')))
const migrationRoot = join(root, 'supabase/migrations')
const synthetic = '/tmp/ledger-fixture'
const addDir = ['--migrations', synthetic]
const pinned = '/tmp/ledger-baseline'
const baseDir = ['--migrations', pinned]
const first = '20270101000000_first.sql'
const second = '20270102000000_second.sql'
const uri = 'postgresql://postgres:disposable%40fixture@127.0.0.1:5432/postgres?sslmode=disable'

try {
  const db = launch(['--name', owner + '-db', '--env', 'POSTGRES_HOST_AUTH_METHOD=trust',
    '--tmpfs', '/var/lib/postgresql/data', 'postgres:17-alpine'])
  const tool = launch(['--name', owner + '-tool', '--network', 'container:' + db,
    '--entrypoint', 'sh', image, '-c', 'sleep 1800'])
  const pg = ['exec', '-i', db, 'psql', '-XqAtw', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'postgres']
  const psql = (input, fail = false) => run(pg, { input, fail })
  const exec = ['exec', '-i', '-e', 'DATABASE_URL=' + uri, tool, 'python3', ...cli]
  const migrate = (args, fail = false) => run([...exec, ...args], { fail })
  const write = (file, sql) => run(['exec', '-i', tool, 'sh', '-c', 'cat > "$1"', 'fixture', synthetic + '/' + file], { input: sql })
  const total = () => Number(psql('select count(*) from fulbo_release.migrations;'))
  const object = (name) => psql("select to_regclass('" + name + "') is not null;")
  const lockWaiters = () => Number(psql("select count(*) from pg_locks where locktype = 'advisory' and not granted;"))
  const applyAsync = () => new Promise((resolve, reject) => {
    const child = spawn('docker', [...prefix, ...exec, 'apply', ...addDir], { stdio: ['ignore', 'ignore', 'pipe'] })
    let error = ''
    child.stderr.on('data', (data) => { error += data })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, error }))
  })

  let ready = false
  for (let count = 0; count < 45 && !ready; count++) {
    ready = spawnSync('docker', [...prefix, 'exec', db, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', 'postgres']).status === 0
    if (!ready) await delay(500)
  }
  assert.ok(ready, 'disposable PostgreSQL did not start')
  assert.match(psql('show server_version;'), /^17\./)
  const adopt = ['adopt', '--confirm-baseline', baseline.manifest_sha256]
  // Baseline checks run on the pinned files only; real migrations added after the baseline are applied later.
  const all = readdirSync(migrationRoot).filter((name) => name.endsWith('.sql')).sort()
  const extra = all.filter((name) => !baseline.entries.some((row) => row[1] === name))
  run(['exec', tool, 'sh', '-c', 'mkdir "$1"; cp /app/supabase/migrations/*.sql "$1"/', 'fixture', pinned])
  for (const name of extra) run(['exec', tool, 'rm', pinned + '/' + name])
  assert.equal(migrate(['fingerprint', ...baseDir]), baseline.manifest_sha256)
  assert.match(migrate(adopt, true), /database catalog does not match/)
  assert.match(migrate(['apply'], true), /migration ledger missing/)
  assert.match(migrate(['verify'], true), /migration ledger missing/)
  assert.equal(object('fulbo_release.migrations'), 'f')

  psql('create role authenticator login noinherit;' + read(join(root, 'infra/test/roster-roles/bootstrap.sql')))
  for (const { 1: name } of baseline.entries) {
    assert.ok(all.includes(name))
    let sql = read(join(migrationRoot, name))
    if (name === '20260803183844_admin_metrics_access.sql') {
      // Use the same synthetic identity as the existing release fixture.
      const historicalSeed = /'[0-9a-f-]{36}', 'superadmin'/g
      assert.equal([...sql.matchAll(historicalSeed)].length, 1)
      sql = sql.replace(historicalSeed, "'50000000-0000-0000-0000-000000000001', 'superadmin'")
    }
    psql('begin;\n' + sql + '\ncommit;')
  }
  const probe = () => psql(migrate([...adopt, '--print-catalog-probe']))
  assert.equal(probe(), baseline.catalog_sha256 + '|t')
  psql('alter table fulbo_parejo.players disable row level security;')
  assert.match(probe(), /\|f$/)
  assert.match(migrate(adopt, true), /database catalog does not match/)
  assert.equal(object('fulbo_release.migrations'), 'f')
  psql('alter table fulbo_parejo.players enable row level security;')
  psql('grant usage on schema match_proposal_private to anon;')
  assert.match(migrate(adopt, true), /baseline API or private privileges do not match/)
  assert.equal(object('fulbo_release.migrations'), 'f')
  psql('revoke usage on schema match_proposal_private from anon;')
  assert.match(migrate(['apply'], true), /migration ledger missing/)
  migrate(adopt)
  assert.equal(total(), baseline.entries.length)
  assert.match(migrate(adopt, true), /release schema already exists/)
  migrate(['verify', ...baseDir])
  psql('grant select (sha256) on fulbo_release.migrations to authenticator;')
  assert.match(migrate(['verify', ...baseDir], true), /ledger is exposed/)
  psql('revoke select (sha256) on fulbo_release.migrations from authenticator;')
  const original = psql('select md5(string_agg(recorded_at::text, \',\' order by position)) from fulbo_release.migrations;')
  migrate(['apply', ...baseDir])
  assert.equal(psql('select md5(string_agg(recorded_at::text, \',\' order by position)) from fulbo_release.migrations;'), original)
  console.log('PASS: PostgreSQL 17 baseline is independently replayed, explicit, catalog-guarded and unchanged by apply')

  migrate(['apply'])
  assert.equal(total(), all.length)
  assert.equal(psql('select md5(string_agg(recorded_at::text, \',\' order by position)) from fulbo_release.migrations where position <= ' + baseline.entries.length + ';'), original)
  migrate(['verify'])
  console.log('PASS: ' + extra.length + ' pending repository migration(s) apply on top of the adopted baseline and verify')
  // The backup/restore contract admits an exact fulbo_parejo table set. A migration that adds a
  // table without updating infra/railway/archive_contract.py makes every nightly backup fail closed.
  const contract = read(join(root, 'infra/railway/archive_contract.py'))
  const contractSet = (name) => {
    const block = contract.match(new RegExp('^' + name + ' = frozenset\\(\\{([^}]*)\\}\\)', 'm'))
    assert.ok(block, name + ' not found in archive_contract.py')
    return [...block[1].matchAll(/"([a-z_]+)"/g)].map((match) => match[1])
  }
  const admitted = [...contractSet('APP_TABLES'), 'player_rating_events', ...contractSet('ELO_SNAPSHOT_TABLES'), ...contractSet('GUEST_RESULT_TABLES'), ...contractSet('RATING_STATE_TABLES'), ...contractSet('PUBLIC_MATCH_TABLES'), ...contractSet('PLAYER_ACCOUNT_TABLES'), ...contractSet('PUSH_TABLES')].sort().join(',')
  const tablesSql = "select string_agg(c.relname, ',' order by c.relname collate \"C\") from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'fulbo_parejo' and c.relkind = 'r';"
  assert.equal(psql(tablesSql), admitted, 'fulbo_parejo tables after all migrations differ from the backup archive contract')
  // Negative control: the comparison itself must flag a table the contract does not list.
  psql('create table fulbo_parejo.contract_drift_probe (id int);')
  assert.notEqual(psql(tablesSql), admitted, 'an unlisted fulbo_parejo table was not detected')
  psql('drop table fulbo_parejo.contract_drift_probe;')
  assert.equal(psql(tablesSql), admitted)
  console.log('PASS: every fulbo_parejo table after all migrations is admitted by the backup archive contract')
  // The anonymous role reaches fulbo_parejo only for the public match page (20261212130000).
  // Any other function it can execute, or any table privilege it holds, is a public API leak.
  const anonSurfaceSql = "select coalesce(string_agg(p.proname, ',' order by p.proname collate \"C\"), '') from pg_proc p where p.pronamespace = 'fulbo_parejo'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE');"
  const anonTablesSql = "select count(*) from pg_class c where c.relnamespace = 'fulbo_parejo'::regnamespace and c.relkind in ('r', 'v', 'm', 'S') and (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE')));"
  assert.equal(psql(anonSurfaceSql), 'get_public_match', 'anon can execute fulbo_parejo functions beyond get_public_match')
  assert.equal(psql(anonTablesSql), '0', 'anon holds a fulbo_parejo table or sequence privilege')
  // Negative control: a function created without revoking PUBLIC must be flagged.
  psql('create function fulbo_parejo.anon_surface_probe() returns int language sql as $$ select 1 $$;')
  assert.notEqual(psql(anonSurfaceSql), 'get_public_match', 'an anon-executable probe function was not detected')
  psql('drop function fulbo_parejo.anon_surface_probe();')
  console.log('PASS: anon can execute only get_public_match in fulbo_parejo and holds no table privilege')
  const current = migrate(['fingerprint'])
  const readiness = launch(['--name', owner + '-ready', '--network', 'container:' + db,
    '--env', 'DATABASE_URL=' + uri, '--env', 'PORT=8080', image])
  const httpProbe = [
    'import sys, time, urllib.error, urllib.request',
    'url = "http://127.0.0.1:8080/ready/" + sys.argv[1]',
    'for attempt in range(int(sys.argv[2])):',
    '    try:',
    '        with urllib.request.urlopen(url, timeout=5) as response:',
    '            print(response.status, response.read().decode("ascii")); break',
    '    except urllib.error.HTTPError as error:',
    '        print(error.code, error.read().decode("ascii")); break',
    '    except urllib.error.URLError:',
    '        time.sleep(0.2)',
    'else:',
    '    sys.exit("fixture readiness did not start")',
  ].join('\n')
  const requestReadiness = (attempts = '1') => run([
    'exec', tool, 'python3', '-c', httpProbe, current, attempts,
  ])
  const expectedReady = '200 ' + current
  assert.equal(requestReadiness('25'), expectedReady)
  psql("update fulbo_release.migrations set sha256 = repeat('0',64) where position = 7;")
  assert.equal(requestReadiness(), '503 not ready')
  psql("update fulbo_release.migrations set sha256 = '" + baseline.entries[6][2] + "' where position = 7;")
  assert.equal(requestReadiness(), expectedReady)
  stop(readiness)
  ids.pop()
  console.log('PASS: live readiness follows ledger changes without restarting (200 -> 503 -> 200)')

  run(['exec', tool, 'sh', '-c', 'mkdir "$1"; cp /app/supabase/migrations/*.sql "$1"/', 'fixture', synthetic])
  write(first, 'create table fulbo_parejo.fixture_first(id int);\n')
  write(second, 'create table fulbo_parejo.fixture_second(id int);\nselect 1/0;\n')
  assert.match(migrate(['verify', ...addDir], true), /exact migration prefix/)
  assert.match(migrate(['apply', ...addDir], true), /20270102000000 failed \(22012\)/)
  assert.equal(total(), all.length)
  assert.equal(object('fulbo_parejo.fixture_first'), 'f')
  assert.equal(object('fulbo_parejo.fixture_second'), 'f')
  write(second, 'create table fulbo_parejo.fixture_second(id int);\ncommit;\n')
  assert.match(migrate(['apply', ...addDir], true), /20270102000000 failed/)
  assert.equal(total(), all.length)
  assert.equal(object('fulbo_parejo.fixture_first'), 'f')
  write(second, '\\echo unexpected-client-command\n')
  assert.match(migrate(['apply', ...addDir], true), /20270102000000 failed/)
  assert.equal(total(), all.length)
  assert.equal(object('fulbo_parejo.fixture_first'), 'f')
  assert.equal(object('fulbo_parejo.fixture_second'), 'f')
  write(second, 'create table fulbo_parejo.fixture_second(id int);\nselect pg_sleep(3);\n')
  const pair = [applyAsync(), applyAsync()]
  let sawWait = false
  for (let attempt = 0; attempt < 6 && !sawWait; attempt++) {
    await delay(200)
    sawWait = lockWaiters() > 0
  }
  const outcomes = await Promise.all(pair)
  for (const result of outcomes) assert.equal(result.code, 0, result.error)
  assert.ok(sawWait, 'concurrent apply did not observe a serialized PostgreSQL advisory lock waiter')
  assert.equal(total(), all.length + 2)
  assert.equal(object('fulbo_parejo.fixture_first'), 't')
  assert.equal(object('fulbo_parejo.fixture_second'), 't')
  assert.match(migrate(['verify'], true), /exact migration prefix/)
  assert.match(migrate(['apply'], true), /exact migration prefix/)
  migrate(['verify', ...addDir])
  psql("create role fixture_reader login; grant usage on schema fulbo_release to fixture_reader; grant select on fulbo_release.migrations to fixture_reader;")
  run(['exec', '-e', 'PGHOST=127.0.0.1', '-e', 'PGUSER=fixture_reader', '-e', 'PGDATABASE=postgres',
    '-e', 'PGOPTIONS=-c default_transaction_read_only=on', tool, 'python3', ...cli, 'verify', ...addDir])
  const originalFirst = "create table fulbo_parejo.fixture_first(id int);\n"
  write(first, originalFirst + '-- edited migration\n')
  assert.match(migrate(['apply', ...addDir], true), /exact migration prefix/)
  write(first, originalFirst)
  psql('update fulbo_release.migrations set position = ' + (all.length + 3) + ' where position = ' + (all.length + 1) + ';')
  assert.match(migrate(['verify', ...addDir], true), /exact migration prefix/)
  assert.match(migrate(['apply', ...addDir], true), /exact migration prefix/)
  psql('update fulbo_release.migrations set position = ' + (all.length + 1) + ' where position = ' + (all.length + 3) + ';')
  psql("update fulbo_release.migrations set sha256 = repeat('0',64) where position = 1;")
  assert.match(migrate(['verify', ...addDir], true), /exact migration prefix/)
  assert.match(migrate(['apply', ...addDir], true), /exact migration prefix/)
  assert.equal(total(), all.length + 2)
  console.log('PASS: exact prefix, rollback, transaction controls, serialized application, read-only verify and out-of-date images')
} finally {
  const failures = []
  for (const id of ids.reverse()) {
    try {
      stop(id)
    } catch (error) {
      failures.push(id + ': ' + error.message)
    }
  }
  assert.deepEqual(failures, [], 'fixture teardown failed')
}
