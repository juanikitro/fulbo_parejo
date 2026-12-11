// Local restore drill: current migrations -> synthetic seed -> real backup.py -> real restore.py
// into an empty PostgreSQL. Only S3 is replaced (fake-s3.py). Usage: node drill.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const here = fileURLToPath(new URL('./', import.meta.url))
const context = spawnSync('docker', ['context', 'show'], { encoding: 'utf8' })
assert.equal(context.status, 0, context.stderr)
const prefix = ['--context', context.stdout.trim()]
const owner = 'fulbo-drill-' + randomUUID().slice(0, 8)
const labelKey = 'fulbo.restore-drill'
const label = labelKey + '=' + owner
const created = { containers: [], networks: [], volumes: [], images: [] }
const scratch = mkdtempSync(join(tmpdir(), 'fulbo-drill-'))
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const secret = () => randomBytes(18).toString('hex')
const dbPassword = secret()
const authPassword = secret()
const restPassword = secret()
const encryptionKey = randomBytes(32).toString('base64')
const projectId = 'e928083d-6d77-4cc1-8900-d80a8c8aaca3'
const dbAlias = 'postgres.railway.internal'

// Secrets travel through the docker client environment (-e NAME), never argv or output.
const env = { ...process.env, POSTGRES_PASSWORD: dbPassword, PGPASSWORD: dbPassword, AUTH_DB_PASSWORD: authPassword,
  REST_DB_PASSWORD: restPassword, BACKUP_ENCRYPTION_KEY: encryptionKey }

function run(args, { input, fail = false, timeout = 300000 } = {}) {
  const result = spawnSync('docker', [...prefix, ...args], { encoding: 'utf8', input, env, timeout, maxBuffer: 64 * 1024 * 1024 })
  assert.ifError(result.error)
  if (fail) {
    assert.notEqual(result.status, 0, 'unexpected success: ' + args[0])
    return result
  }
  // Never echo stderr on failure: PostgreSQL errors may quote row data.
  assert.equal(result.status, 0, 'docker ' + args[0] + ' failed (exit ' + result.status + ')')
  return result
}

function build(dockerfile, tag) {
  run(['build', '-q', '--label', label, '-f', dockerfile, '-t', tag, root])
  created.images.push(tag)
  return tag
}

async function database(name, network) {
  const id = run(['run', '-d', '--rm', '--pull', 'never', '--label', label, '--name', owner + '-' + name,
    '--network', network, '--network-alias', dbAlias, '--tmpfs', '/var/lib/postgresql/data:uid=105,gid=106',
    '-e', 'POSTGRES_PASSWORD', '-e', 'AUTH_DB_PASSWORD', '-e', 'REST_DB_PASSWORD',
    pgImage]).stdout.trim()
  assert.match(id, /^[0-9a-f]{64}$/)
  created.containers.push(id)
  let ready = false
  for (let n = 0; n < 120 && !ready; n++) {
    ready = spawnSync('docker', [...prefix, 'exec', id, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', 'supabase_admin']).status === 0
    if (!ready) await delay(1000)
  }
  assert.ok(ready, name + ' database did not start')
  await delay(2000) // pg_isready can pass on the init-time server just before its restart
  assert.ok(spawnSync('docker', [...prefix, 'exec', id, 'pg_isready', '-q', '-h', '127.0.0.1']).status === 0)
  return id
}

// Fixture SQL is synthetic, so its psql ERROR lines are safe to show on failure.
function fixtureSql(id, sql, what) {
  const r = spawnSync('docker', [...prefix, 'exec', '-i', id, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', 'postgres'],
    { encoding: 'utf8', input: sql, env, maxBuffer: 64 * 1024 * 1024 })
  assert.ifError(r.error)
  assert.equal(r.status, 0, what + ' failed: ' + (r.stderr.match(/(ERROR|FATAL):.*$/gm) || []).join(' | '))
}

const psqlIn = (id, sql, flags = []) => run(['exec', '-i', id, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', 'postgres', ...flags], { input: sql }).stdout.trim()

function tool(network, program, objectKey, sha) {
  const envFlags = ['-e', 'PGHOST=' + dbAlias,
    // Backup reads as postgres; restore drops and recreates the auth schema, which needs the image superuser.
    '-e', 'PGUSER=' + (program === 'restore' ? 'supabase_admin' : 'postgres'), '-e', 'PGDATABASE=postgres', '-e', 'PGPASSWORD',
    '-e', 'BACKUP_ENCRYPTION_KEY', '-e', 'BACKUP_BUCKET=drill-bucket', '-e', 'BACKUP_PHASE=scheduled',
    '-e', 'AWS_ENDPOINT_URL=https://s3.invalid', '-e', 'AWS_DEFAULT_REGION=us-east-1',
    '-e', 'AWS_ACCESS_KEY_ID=drill', '-e', 'AWS_SECRET_ACCESS_KEY=drill', '-e', 'RAILWAY_PROJECT_ID=' + projectId]
  if (objectKey) envFlags.push('-e', 'RESTORE_OBJECT_KEY=' + objectKey, '-e', 'RESTORE_SHA256=' + sha)
  return (fail = false) => {
    const r = spawnSync('docker', [...prefix, 'run', '--rm', '-i', '--pull', 'never', '--label', label, '--network', network,
      '-v', volume + ':/fake-s3', ...envFlags, '--entrypoint', 'python3', backupImage, '-', program],
      { encoding: 'utf8', input: readFileSync(join(here, 'fake-s3.py'), 'utf8'), env, timeout: 300000, maxBuffer: 64 * 1024 * 1024 })
    assert.ifError(r.error)
    // backup.py and restore.py print phases and exception summaries, never PostgreSQL stderr.
    const summary = () => program + ' exit ' + r.status + ': ' + r.stdout.trim().split('\n').slice(-4).join(' | ') +
      ' || ' + r.stderr.trim().split('\n').slice(-1)[0]
    if (fail) assert.notEqual(r.status, 0, 'unexpected success: ' + summary())
    else assert.equal(r.status, 0, summary())
    return r
  }
}

// Replace the one historical production identity in an old migration with a synthetic one (same as the ledger test).
function migrationSql(name) {
  let sql = read(join(root, 'supabase/migrations', name))
  if (name === '20260803183844_admin_metrics_access.sql') {
    const historicalSeed = /'[0-9a-f-]{36}', 'superadmin'/g
    assert.equal([...sql.matchAll(historicalSeed)].length, 1)
    sql = sql.replace(historicalSeed, "'50000000-0000-0000-0000-000000000001', 'superadmin'")
  }
  return sql
}

const countsSql = `
select 'auth.users|' || count(*) from auth.users
union all select 'fulbo_parejo.' || c.relname || '|' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from fulbo_parejo.%I', c.relname), false, true, '')))[1]::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'fulbo_parejo' and c.relkind = 'r'
union all select 'timeline_seq|' || last_value || ',' || is_called from fulbo_parejo.rating_timeline_order
order by 1;`

let pgImage, backupImage, volume
try {
  console.log('drill: building production images')
  pgImage = build('infra/railway/Dockerfile.postgres', owner + '-pg:local')
  backupImage = build('infra/railway/Dockerfile.backup', owner + '-backup:local')
  volume = owner + '-s3'
  run(['volume', 'create', '--label', label, volume])
  created.volumes.push(volume)
  const srcNet = owner + '-src', dstNet = owner + '-dst'
  for (const net of [srcNet, dstNet]) {
    run(['network', 'create', '--internal', '--label', label, net])
    created.networks.push(net)
  }

  console.log('drill: starting source and destination PostgreSQL')
  const [src, dst] = await Promise.all([database('src', srcNet), database('dst', dstNet)])

  console.log('drill: applying every migration to source, then synthetic seed')
  // The proposal-privacy migration creates fulbo_match_proposal itself on the source.
  psqlIn(src, "insert into auth.users (id) values ('50000000-0000-0000-0000-000000000001') on conflict do nothing;")
  const migrations = readdirSync(join(root, 'supabase/migrations')).filter((n) => n.endsWith('.sql')).sort()
  assert.ok(migrations.length > 0)
  for (const name of migrations) fixtureSql(src, 'begin;\n' + migrationSql(name) + '\ncommit;', name)
  fixtureSql(src, read(join(here, 'seed.sql')), 'seed.sql')
  const before = psqlIn(src, countsSql)
  assert.match(before, /fulbo_parejo\.players\|4/)
  assert.match(before, /fulbo_parejo\.player_rating_events\|1/)
  assert.match(before, /fulbo_parejo\.player_elo_backup\|1/)
  assert.match(before, /fulbo_parejo\.match_participant_elo_backup\|1/)
  assert.match(before, /timeline_seq\|1,true/)
  assert.match(before, /auth\.users\|\d+/)
  console.log('drill: source fixture\n' + before)

  console.log('drill: running backup.py')
  const backup = tool(srcNet, 'backup')().stdout
  const line = backup.split('\n').find((l) => l.includes('ENCRYPTED_BACKUP_ROUNDTRIP_OK'))
  assert.ok(line, 'backup did not report ENCRYPTED_BACKUP_ROUNDTRIP_OK')
  const stored = JSON.parse(line)
  assert.equal(stored.phase, 'scheduled')

  console.log('drill: preparing empty destination')
  psqlIn(dst, 'create role fulbo_match_proposal nologin noinherit;')
  assert.equal(psqlIn(dst, 'select count(*) from auth.users;'), '0')
  assert.equal(psqlIn(dst, "select count(*) from pg_namespace where nspname in ('fulbo_parejo','match_proposal_private');"), '0')

  console.log('drill: running restore.py')
  const restoreTool = tool(dstNet, 'restore', stored.key, stored.sha256)
  const restored = restoreTool().stdout
  const result = JSON.parse(restored.split('\n').find((l) => l.includes('RESTORE_DATA_EXACT_MATCH')))
  assert.equal(result.message, 'RESTORE_DATA_EXACT_MATCH')
  assert.equal(result.rating_timeline_verified, true)
  assert.ok(result.tables > 0 && result.rows > 0)

  const after = psqlIn(dst, countsSql)
  assert.equal(after, before, 'destination counts differ from source')
  const schema = "select md5(string_agg(table_schema || '.' || table_name || '.' || column_name || ':' || data_type, ',' order by table_schema, table_name, ordinal_position)) from information_schema.columns where table_schema in ('fulbo_parejo','auth','match_proposal_private')"
  assert.equal(psqlIn(dst, schema), psqlIn(src, schema), 'column inventory differs')
  console.log('PASS: restore matched (' + result.tables + ' tables, ' + result.rows + ' rows, timeline verified); counts and columns equal source')

  // Negative: the destination is now populated, so a second restore must refuse before writing.
  const second = restoreTool(true)
  assert.match(second.stderr, /Destination is not empty/)
  assert.equal(psqlIn(dst, countsSql), before, 'refused restore changed the destination')
  console.log('PASS: restore into a non-empty destination refused without changes')
} finally {
  const failures = []
  const attempt = (args) => {
    const r = spawnSync('docker', [...prefix, ...args], { encoding: 'utf8' })
    if (r.status !== 0 && !/no such|not found/i.test(r.stderr)) failures.push(args.join(' ') + ': ' + r.stderr.trim())
  }
  for (const id of created.containers) attempt(['stop', '-t', '2', id])
  for (const net of created.networks) attempt(['network', 'rm', net])
  for (const v of created.volumes) attempt(['volume', 'rm', v])
  for (const image of created.images) attempt(['rmi', image])
  rmSync(scratch, { recursive: true, force: true })
  const left = ['ps', 'network ls', 'volume ls'].map((cmd) => spawnSync('docker', [...prefix, ...cmd.split(' '), ...(cmd === 'ps' ? ['-a', '-q'] : ['-q']), '--filter', 'label=' + label], { encoding: 'utf8' }).stdout.trim())
  if (left.some(Boolean) || failures.length) console.error('CLEANUP INCOMPLETE', failures, left)
  else console.log('drill: cleanup verified, nothing labelled ' + owner + ' remains')
  process.exitCode = process.exitCode || (left.some(Boolean) || failures.length ? 1 : 0)
}
