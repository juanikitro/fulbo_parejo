import { readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const [project, mode, transport] = process.argv.slice(2)
if (!/^fulbo-t4-[a-z0-9-]+$/.test(project ?? '') || !['red', 'green'].includes(mode)) {
  throw new Error('Usage: node infra/test/roster-roles/checks.mjs fulbo-t4-<unique> red|green')
}

function psql(...scripts) {
  const result = spawnSync('docker', ['--context', 'desktop-linux', 'compose', '-f',
    'infra/test/roster-roles/compose.yml', '-p', project, 'exec', '-T', 'db',
    'psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres'], {
    input: scripts.join('\n'), encoding: 'utf8',
  })
  if (result.status !== 0) throw new Error(result.stderr || String(result.error))
}

const read = (path) => readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
const migrationDir = 'supabase/migrations'
const migrations = readdirSync(migrationDir).filter((file) => file.endsWith('.sql')).sort()
const privacy = '20261210170000_roster_proposal_privacy.sql'
const chosen = migrations.filter((file) => mode === 'green' || file !== privacy)
const migrationSql = (file) => {
  const sql = read(`${migrationDir}/${file}`)
  // Exercise the historical seed logic with a synthetic account, not the original UUID.
  return file === '20260803183844_admin_metrics_access.sql'
    ? sql.replace(/('[0-9a-f-]{36}'), 'superadmin'/, "'50000000-0000-0000-0000-000000000001', 'superadmin'")
    : sql
}
psql(read('infra/test/roster-roles/bootstrap.sql'), ...chosen.map((file) => `begin;\n${migrationSql(file)}\ncommit;`))
if (mode === 'green' && migrations.includes('20261210160000_rating_timeline.sql')) {
  psql(read('supabase/tests/rating_timeline.sql'))
  console.log('PASS: rating timeline on the combined migration chain')
}
psql(read('infra/test/roster-roles/seed.sql'))

const id = (type, n) => `'${type}0000000-0000-0000-0000-00000000000${n}'`
const [owner, technical, player, outsider] = [1, 2, 3, 4].map((n) => id(1, n))
const [first, second] = [1, 2].map((n) => id(2, n))
const [ada, bea, archived, other] = [1, 2, 3, 4].map((n) => id(3, n))
const match = id(4, 1)
const assertion = (condition, label) => `do $$ begin
  if not coalesce((${condition}), false) then raise exception '${label}'; end if;
end $$;`
const actor = (user) => `reset role; set role authenticated; set request.jwt.claim.sub = ${user};`
const role = (roster) => `fulbo_parejo.get_roster_role(${roster})`
const catalog = (roster) => `fulbo_parejo.proposal_roster_catalog(${roster})`
const inputs = (user, roster, array) => `match_proposal_private.proposal_inputs(${user}, ${roster}, array[${array}]::uuid[])`
const assertSql = (value, label) => assertion(value, label)

// RED checks an absent contract, without reading private data from the previous schema.
psql(assertSql("to_regprocedure('fulbo_parejo.get_roster_role(uuid)') is not null", 'ROLE_PROJECTION_NOT_INSTALLED'))
if (mode === 'red') throw new Error('Expected pre-migration role projection to be missing')

psql(
  actor(player),
  assertSql(`${role(first)} = 'player' and ${role(second)} = 'owner'`, 'role is scoped to roster'),
  assertSql(`(select array_agg(name order by name) from ${catalog(first)}) = array['Ada','Bea']`, 'catalog excludes archived or foreign players'),
  assertSql(`(select to_jsonb(c) ?& array['id','name','icon','color','preferred_position']
    and (select count(*) from jsonb_object_keys(to_jsonb(c))) = 5 from ${catalog(first)} c limit 1)`, 'catalog allowlist'),
  ...['players', 'matches', 'match_participants', 'match_results'].map((table) =>
    assertSql(`not exists (select 1 from fulbo_parejo.${table}${table === 'players' ? ` where roster_id = ${first}` : ''})`, `player has no direct ${table} access`)),
  assertSql(`(select count(*) from fulbo_parejo.players where roster_id = ${second}) = 1`, 'same account retains owner rights elsewhere'),
  assertSql(`(select count(*) from fulbo_parejo.list_roster_access(${first})) = 0`, 'player cannot list accesses'),
  `do $$ begin perform fulbo_parejo.reset_player_learning(${ada});
     raise exception 'player reset accepted'; exception when insufficient_privilege then null; end $$;`,
  `do $$ begin update fulbo_parejo.players set name = 'Not allowed' where roster_id = ${first};
     if found then raise exception 'player write accepted'; end if; end $$;`,
  `do $$ begin perform fulbo_parejo.record_match(${first}, '[]', '[]', null, 'draw', null, '[]');
     raise exception 'record accepted'; exception when raise_exception then
     if sqlerrm <> 'Plantel no encontrado o sin permiso.' then raise; end if; end $$;`,
  `do $$ begin perform fulbo_parejo.manage_match_history(${match}, 'delete', null, null);
     raise exception 'history write accepted'; exception when raise_exception then
     if sqlerrm <> 'Partido no encontrado o sin permiso.' then raise; end if; end $$;`,
  actor(outsider),
  assertSql(`${role(first)} is null and not exists (select 1 from ${catalog(first)})`, 'outsider denied'),
  actor(technical),
  assertSql(`${role(first)} = 'technical' and (select count(*) from fulbo_parejo.players where roster_id = ${first}) = 3`, 'technical direct rating loader'),
  assertSql(`(select count(*) from fulbo_parejo.match_participants) = 2`, 'technical history loader'),
  `do $$ begin update fulbo_parejo.players set name = name where id = ${ada};
     if not found then raise exception 'technical write denied'; end if; end $$;`,
  assertSql(`(select base_rating = 8 and learned_rating = 9 and secondary_position = 'PO'
    from fulbo_parejo.update_roster_player(${ada}, 'Ada', 8, 'DFC', 'A', '#000000', 'PO', true))`,
    'technical RPC edits base and position without losing learning'),
  assertSql(`(select count(*) from fulbo_parejo.list_roster_access(${first})) = 3`, 'technical can list accesses'),
  assertSql(`(select expires_at - now() = interval '3 days' from fulbo_parejo.create_roster_invitation(${first}, 'player'))`, 'three day player invite'),
  `do $$ begin perform fulbo_parejo.create_roster_invitation(${first}, 'technical');
     raise exception 'technical invite accepted'; exception when raise_exception then
     if sqlerrm <> 'No tenés permiso para invitar con ese rol.' then raise; end if; end $$;`,
  actor(owner),
  `select token from fulbo_parejo.create_roster_invitation(${first}, 'technical') \\gset`,
  actor(technical),
  `select fulbo_parejo.accept_roster_invitation(:'token');`,
  actor(outsider),
  `select fulbo_parejo.accept_roster_invitation(:'token');`,
  assertSql(`${role(first)} = 'technical'`, 'owner can invite technical'),
  actor(owner),
  `select fulbo_parejo.remove_roster_access(${first}, ${outsider});`,
  `select fulbo_parejo.update_roster_access_role(${first}, ${technical}, 'player');`,
  actor(technical),
  assertSql(`${role(first)} = 'player' and not exists (select 1 from fulbo_parejo.players)`, 'downgrade removes rating access'),
  actor(owner),
  `select fulbo_parejo.update_roster_access_role(${first}, ${technical}, 'technical');`,
  `select fulbo_parejo.transfer_roster_ownership(${first}, ${technical});`,
  assertSql(`${role(first)} = 'technical'`, 'transfer converts previous owner to technical'),
  actor(technical),
  assertSql(`${role(first)} = 'owner'`, 'transfer installs new owner'),
  'reset role;',
  assertSql("not has_table_privilege('authenticated', 'fulbo_parejo.roster_members', 'SELECT')", 'legacy view remains ungranted'),
  assertSql("not has_function_privilege('anon', 'fulbo_parejo.proposal_roster_catalog(uuid)', 'EXECUTE')", 'catalog requires authentication'),
  assertSql("not has_schema_privilege('authenticated', 'match_proposal_private', 'USAGE') and not has_schema_privilege('anon', 'match_proposal_private', 'USAGE')", 'private input is not a browser RPC'),
  assertSql("not has_function_privilege('authenticated', 'match_proposal_private.proposal_inputs(uuid,uuid,uuid[])', 'EXECUTE') and not has_function_privilege('anon', 'match_proposal_private.proposal_inputs(uuid,uuid,uuid[])', 'EXECUTE')", 'private function denies browser roles'),
  assertSql("not has_table_privilege('fulbo_match_proposal', 'fulbo_parejo.players', 'SELECT,UPDATE,INSERT,DELETE') and not pg_has_role('fulbo_match_proposal', 'authenticated', 'MEMBER') and not pg_has_role('fulbo_match_proposal', 'service_role', 'MEMBER')", 'service credential has only function access'),
  'begin read only; set local role fulbo_match_proposal;',
  assertSql(`jsonb_array_length(${inputs(player, first, [ada, bea])}->'players') = 2`, 'exact active selected IDs load for player'),
  assertSql(`jsonb_array_length(${inputs(player, first, [ada, bea])}->'history') = 1`, 'matcher reuses selected pair history'),
  ...[[outsider, first, [ada, bea]], [player, second, [ada, bea]], [player, first, [ada, other]],
    [player, first, [ada, archived]], [player, first, [ada, ada]]].map(([user, roster, lineup]) =>
    assertSql(`${inputs(user, roster, lineup)} is null`, 'invalid actor or lineup denied')),
  'rollback;',
)
console.log('PASS: synthetic roster roles, invitation management, and private proposal inputs')

if (transport === 'http') {
  // The production migration never creates a login. Enable it only in this synthetic database.
  psql('alter role fulbo_match_proposal login;')
  const script = `
    import assert from 'node:assert/strict';
    const endpoint = 'http://proposal:8000/functions/v1/match-proposals';
    const payload = { rosterId: ${JSON.stringify(first.slice(1, -1))},
      playerIds: ${JSON.stringify([ada, bea].map((x) => x.slice(1, -1)))} };
    const submit = (token, body = payload) => fetch(endpoint, {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    });
    const allowed = await submit('fixture-player');
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await allowed.json(), { teamOne: [payload.playerIds[0]], teamTwo: [payload.playerIds[1]], unassigned: null });
    const reversed = await submit('fixture-player', { ...payload, playerIds: [...payload.playerIds].reverse() });
    assert.equal(reversed.status, 200);
    assert.deepEqual(await reversed.json(), { teamOne: [payload.playerIds[0]], teamTwo: [payload.playerIds[1]], unassigned: null });
    assert.equal((await submit('fixture-outsider')).status, 403);
    assert.equal((await submit('invalid')).status, 401);
    assert.equal((await submit('fixture-player', { ...payload, rosterId: ${JSON.stringify(second.slice(1, -1))} })).status, 403);
    console.log('PASS: real HTTP and database boundary with synthetic Auth');
  `
  const result = spawnSync('docker', ['--context', 'desktop-linux', 'compose', '-f',
    'infra/test/roster-roles/compose.yml', '-p', project, '--profile', 'http', 'exec', '-T', 'auth',
    'node', '--input-type=module'], { input: script, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr || String(result.error))
  process.stdout.write(result.stdout)
}
