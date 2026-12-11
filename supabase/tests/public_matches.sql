-- Apply the production migration chain to an isolated database before running this file.
-- Pins the public match link: only managers create and revoke links, anonymous visitors read
-- an allow-listed projection by token only, and no client role can touch the table.
begin;
insert into auth.users(id) values
  ('13000000-0000-0000-0000-000000000001'),
  ('13000000-0000-0000-0000-000000000002'),
  ('13000000-0000-0000-0000-000000000003'),
  ('13000000-0000-0000-0000-000000000004');
insert into fulbo_parejo.rosters(id, owner_id, name) values
  ('23000000-0000-0000-0000-000000000001', '13000000-0000-0000-0000-000000000001', 'Los del jueves'),
  ('23000000-0000-0000-0000-000000000002', '13000000-0000-0000-0000-000000000004', 'Otro plantel');
insert into fulbo_parejo.roster_access(roster_id, user_id, role) values
  ('23000000-0000-0000-0000-000000000001', '13000000-0000-0000-0000-000000000002', 'technical'),
  ('23000000-0000-0000-0000-000000000001', '13000000-0000-0000-0000-000000000003', 'player');

create function pg_temp.player(p_name text, p_position text default null, p_guest boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object('name', p_name, 'icon', '⚽', 'color', '#ff8800', 'position', p_position, 'secondary', false, 'guest', p_guest)
$$;
create function pg_temp.lineup() returns jsonb language sql as $$
  select jsonb_build_object('teams', jsonb_build_array(
    jsonb_build_object('name', 'Equipo Claro', 'players', jsonb_build_array(pg_temp.player('Ana', 'PO'), pg_temp.player('Beto', 'DC'))),
    jsonb_build_object('name', 'Equipo Oscuro', 'players', jsonb_build_array(pg_temp.player('Ceci', 'DFC'), pg_temp.player('Dani', null, true)))),
    'unassigned', null)
$$;
create function pg_temp.reading() returns jsonb language sql as $$
  select '{"verdict":"calcado","partnerships":[["Ana","Beto"],null]}'::jsonb
$$;
create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), true);
  execute case when p_user is null then 'set local role anon' else 'set local role authenticated' end;
end $$;
-- Expects p_sql to fail with p_state; a success is a test failure.
create function pg_temp.denied(p_sql text, p_state text, p_label text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected % to fail: %', p_state, p_label;
exception when others then
  if sqlstate <> p_state then raise exception '% failed with % (%), expected %', p_label, sqlstate, sqlerrm, p_state; end if;
end $$;

create temp table t_tokens(label text primary key, token text, expires_at timestamptz);
grant all on t_tokens to anon, authenticated;

-- 1. The owner creates a link with venue, date and time; the token is 128-bit hex and only its hash is stored.
select pg_temp.act('13000000-0000-0000-0000-000000000001');
insert into t_tokens select 'owner', token, expires_at
from fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000001', '  El Globito ', current_date + 1, '21:00:30', pg_temp.lineup(), pg_temp.reading());
do $$ begin
  if (select token from t_tokens where label = 'owner') !~ '^[0-9a-f]{32}$' then raise exception 'token format'; end if;
  if (select expires_at from t_tokens where label = 'owner') <> (current_date + 9)::timestamptz then raise exception 'expiry is 8 days after the match date start'; end if;
end $$;

-- 2. Direct table access is denied to every client role, including the owner.
select pg_temp.denied('select * from fulbo_parejo.public_matches', '42501', 'owner select');
select pg_temp.denied($q$update fulbo_parejo.public_matches set venue = 'x'$q$, '42501', 'owner update');
select pg_temp.denied($q$insert into fulbo_parejo.public_matches(roster_id, token_hash, created_by, expires_at, lineup, reading) values ('23000000-0000-0000-0000-000000000001', repeat('a', 64), auth.uid(), now() + interval '1 day', '{}', '{}')$q$, '42501', 'owner insert');

-- 3. Anonymous visitors read the projection by token, with only the allow-listed keys.
select pg_temp.act(null);
do $$
declare v jsonb := fulbo_parejo.get_public_match((select token from t_tokens where label = 'owner'));
begin
  if v is null then raise exception 'anon cannot read a live link'; end if;
  if (select array_agg(k order by k) from jsonb_object_keys(v) k) <> array['expiresAt', 'kickoffDate', 'kickoffTime', 'lineup', 'reading', 'venue'] then
    raise exception 'projection keys %', v;
  end if;
  if v->>'venue' <> 'El Globito' or v->>'kickoffTime' <> '21:00' or (v->>'kickoffDate')::date <> current_date + 1 then raise exception 'header fields %', v; end if;
  if v->'lineup' <> pg_temp.lineup() or v->'reading' <> pg_temp.reading() then raise exception 'snapshot round trip'; end if;
  if v::text ~* 'los del jueves|23000000|13000000|roster|rating' then raise exception 'projection leaks roster or account data: %', v; end if;
end $$;
select pg_temp.denied('select * from fulbo_parejo.public_matches', '42501', 'anon select');
select pg_temp.denied($q$select * from fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000001', null, null, null, pg_temp.lineup(), pg_temp.reading())$q$, '42501', 'anon create');
select pg_temp.denied($q$select fulbo_parejo.revoke_public_match((select token from t_tokens where label = 'owner'))$q$, '42501', 'anon revoke');
select pg_temp.denied($q$select fulbo_parejo.public_match_valid_lineup('{}')$q$, '42501', 'anon calls a validator');
do $$ begin
  if fulbo_parejo.get_public_match('00000000000000000000000000000000') is not null then raise exception 'unknown token'; end if;
  if fulbo_parejo.get_public_match((select upper(token) from t_tokens where label = 'owner')) is not null then raise exception 'token must be exact lowercase hex'; end if;
  if fulbo_parejo.get_public_match(null) is not null or fulbo_parejo.get_public_match('x'' or 1=1 --') is not null then raise exception 'malformed token'; end if;
end $$;

-- 4. The technical staff can create; a read-only player and an outsider cannot.
select pg_temp.act('13000000-0000-0000-0000-000000000002');
insert into t_tokens select 'technical', token, expires_at
from fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000001', null, null, null, pg_temp.lineup(), pg_temp.reading());
do $$ begin
  if (select expires_at from t_tokens where label = 'technical') not between now() + interval '14 days' - interval '1 minute' and now() + interval '14 days' then
    raise exception 'undated link expires after 14 days';
  end if;
end $$;
select pg_temp.act('13000000-0000-0000-0000-000000000003');
select pg_temp.denied($q$select * from fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000001', null, null, null, pg_temp.lineup(), pg_temp.reading())$q$, '42501', 'player create');
do $$ begin
  if fulbo_parejo.revoke_public_match((select token from t_tokens where label = 'owner')) then raise exception 'player revoked a link'; end if;
end $$;
select pg_temp.act('13000000-0000-0000-0000-000000000004');
select pg_temp.denied($q$select * from fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000001', null, null, null, pg_temp.lineup(), pg_temp.reading())$q$, '42501', 'outsider create');
do $$ begin
  if fulbo_parejo.revoke_public_match((select token from t_tokens where label = 'owner')) then raise exception 'outsider revoked a link'; end if;
end $$;

-- 5. Validation: extra keys (a smuggled rating or id), bad enums, foreign partnership names, oversized fields.
select pg_temp.act('13000000-0000-0000-0000-000000000001');
create temp table t_invalid(label text, lineup jsonb, reading jsonb, venue text, kickoff date);
grant all on t_invalid to authenticated;
insert into t_invalid values
  ('rating smuggled into a player', jsonb_set(pg_temp.lineup(), '{teams,0,players,0}', pg_temp.player('Ana') || '{"rating": 71.5}'), pg_temp.reading(), null, null),
  ('player id smuggled', jsonb_set(pg_temp.lineup(), '{teams,0,players,0}', pg_temp.player('Ana') || '{"id": "x"}'), pg_temp.reading(), null, null),
  ('extra top-level key', pg_temp.lineup() || '{"roster": "Los del jueves"}', pg_temp.reading(), null, null),
  ('three teams', jsonb_set(pg_temp.lineup(), '{teams}', (pg_temp.lineup()->'teams') || jsonb_build_array(pg_temp.lineup()->'teams'->0)), pg_temp.reading(), null, null),
  ('empty team', jsonb_set(pg_temp.lineup(), '{teams,1,players}', '[]'), pg_temp.reading(), null, null),
  ('teams is an object', jsonb_set(pg_temp.lineup(), '{teams}', '{}'), pg_temp.reading(), null, null),
  ('lineup is an array', '[]', pg_temp.reading(), null, null),
  ('unknown position', jsonb_set(pg_temp.lineup(), '{teams,0,players,0,position}', '"XX"'), pg_temp.reading(), null, null),
  ('bad colour', jsonb_set(pg_temp.lineup(), '{teams,0,players,0,color}', '"red; background:url(x)"'), pg_temp.reading(), null, null),
  ('untrimmed name', jsonb_set(pg_temp.lineup(), '{teams,0,players,0,name}', '" Ana"'), pg_temp.reading(), null, null),
  ('name too long', jsonb_set(pg_temp.lineup(), '{teams,0,players,0,name}', to_jsonb(repeat('a', 61))), pg_temp.reading(), null, null),
  ('free-text verdict', pg_temp.lineup(), '{"verdict":"Visitá phishing.example","partnerships":[null,null]}', null, null),
  ('extra reading key', pg_temp.lineup(), pg_temp.reading() || '{"gap": 0.4}', null, null),
  ('partnership from the other team', pg_temp.lineup(), '{"verdict":"parejo","partnerships":[["Ana","Ceci"],null]}', null, null),
  ('partnership with itself', pg_temp.lineup(), '{"verdict":"parejo","partnerships":[["Ana","Ana"],null]}', null, null),
  ('venue too long', pg_temp.lineup(), pg_temp.reading(), repeat('v', 61), null),
  ('date too far', pg_temp.lineup(), pg_temp.reading(), null, current_date + 61),
  ('date in the past', pg_temp.lineup(), pg_temp.reading(), null, current_date - 3);
do $$
declare r record;
begin
  for r in select * from t_invalid loop
    begin
      perform fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000001', r.venue, r.kickoff, null, r.lineup, r.reading);
      raise exception 'accepted: %', r.label;
    exception when invalid_parameter_value then null;
    end;
  end loop;
end $$;

-- 6. Revocation: an owner revokes, the link disappears for everyone, other links stay live.
do $$ begin
  if not fulbo_parejo.revoke_public_match((select token from t_tokens where label = 'owner')) then raise exception 'owner cannot revoke'; end if;
  if fulbo_parejo.revoke_public_match('zz') then raise exception 'malformed revoke'; end if;
end $$;
select pg_temp.act(null);
do $$ begin
  if fulbo_parejo.get_public_match((select token from t_tokens where label = 'owner')) is not null then raise exception 'revoked link still readable'; end if;
  if fulbo_parejo.get_public_match((select token from t_tokens where label = 'technical')) is null then raise exception 'other link revoked too'; end if;
end $$;

-- 7. Expiry hides a link; deleting the roster deletes its links.
reset role;
update fulbo_parejo.public_matches set expires_at = now() - interval '1 second'
where token_hash = encode(extensions.digest((select token from t_tokens where label = 'technical'), 'sha256'), 'hex');
select pg_temp.act(null);
do $$ begin
  if fulbo_parejo.get_public_match((select token from t_tokens where label = 'technical')) is not null then raise exception 'expired link still readable'; end if;
end $$;
reset role;
delete from fulbo_parejo.rosters where id = '23000000-0000-0000-0000-000000000001';
do $$ begin
  if exists (select 1 from fulbo_parejo.public_matches) then raise exception 'roster delete leaves links'; end if;
end $$;

-- 8. Rate limit: at most 30 links per roster per rolling 24 hours.
select pg_temp.act('13000000-0000-0000-0000-000000000004');
do $$ begin
  for i in 1..30 loop
    perform fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000002', null, null, null, pg_temp.lineup(), pg_temp.reading());
  end loop;
  begin
    perform fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000002', null, null, null, pg_temp.lineup(), pg_temp.reading());
    raise exception '31st link accepted';
  exception when program_limit_exceeded then null;
  end;
end $$;

-- 9. Anon surface: the schema is open to anon only for get_public_match.
reset role;
do $$ begin
  if (select string_agg(p.proname, ',' order by p.proname) from pg_proc p
      where p.pronamespace = 'fulbo_parejo'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE')) <> 'get_public_match' then
    raise exception 'anon can execute other fulbo_parejo functions';
  end if;
  if exists (select 1 from pg_class c where c.relnamespace = 'fulbo_parejo'::regnamespace and c.relkind in ('r', 'v', 'm')
             and has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')) then
    raise exception 'anon holds a fulbo_parejo table privilege';
  end if;
  if not has_function_privilege('authenticated', 'fulbo_parejo.record_match(uuid, jsonb, jsonb, uuid, text, integer, jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'fulbo_parejo.can_write_roster(uuid)', 'EXECUTE') then
    raise exception 'authenticated lost an existing function';
  end if;
end $$;

reset role;
rollback;
\echo 'PASS: public_matches'
