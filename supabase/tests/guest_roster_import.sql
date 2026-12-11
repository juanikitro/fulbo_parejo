-- Apply the production migration chain to an isolated database before running this file.
-- Pins the contract the guest import (src/lib/guestImport.ts, importGuestRoster) relies on:
-- an account inserts its roster and players with client-chosen ids through plain table writes
-- with `on conflict (id) do nothing`; retries never duplicate; RLS still denies everyone else.
begin;
insert into auth.users(id) values
  ('13000000-0000-0000-0000-000000000001'),
  ('13000000-0000-0000-0000-000000000002')
on conflict do nothing;

create function pg_temp.import_as_owner() returns void language sql as $$
  insert into fulbo_parejo.rosters(id, owner_id, name)
  values ('23000000-0000-4000-8000-000000000001', '13000000-0000-0000-0000-000000000001', 'Mi plantel')
  on conflict (id) do nothing;
  insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, rating_sd,
    preferred_position, secondary_position, icon, color, archived_at)
  values
    ('33000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', 'Ana', 62, 62, 62, 9, 9, 'PO', 'DFC', '🧤', '#a855f7', null),
    ('33000000-0000-4000-8000-000000000002', '23000000-0000-4000-8000-000000000001', 'Beto', 48, 48, 48, null, null, null, null, '⚽', '#ff6b35', now())
  on conflict (id) do nothing;
$$;

set local search_path = fulbo_parejo;
set local role authenticated;
set local request.jwt.claim.sub = '13000000-0000-0000-0000-000000000001';
do $test$
declare
  roster constant uuid := '23000000-0000-4000-8000-000000000001';
begin
  -- 1. First import and two retries (lost responses) leave exactly one roster and two players.
  perform pg_temp.import_as_owner();
  perform pg_temp.import_as_owner();
  perform pg_temp.import_as_owner();
  if (select count(*) from rosters where id = roster) <> 1 then raise exception 'roster duplicated or missing'; end if;
  if (select count(*) from players where roster_id = roster) <> 2 then raise exception 'players duplicated or missing'; end if;
  if (select owner_id from rosters where id = roster) <> '13000000-0000-0000-0000-000000000001' then raise exception 'wrong owner'; end if;
  -- 2. The imported values are the initial ones; the archived player keeps its state.
  if not exists (select 1 from players where name = 'Ana' and base_rating = 62 and learned_rating = 62 and prior_sd = 9
    and rating_sd = 9 and preferred_position = 'PO' and secondary_position = 'DFC' and icon = '🧤' and archived_at is null) then
    raise exception 'Ana not imported as sent';
  end if;
  if not exists (select 1 from players where name = 'Beto' and archived_at is not null) then raise exception 'archive state lost'; end if;
end
$test$;

-- 3. Another account: cannot add players to that roster, cannot create a roster for that owner,
--    and reusing its ids changes nothing (no takeover, no overwrite).
set local request.jwt.claim.sub = '13000000-0000-0000-0000-000000000002';
do $test$
begin
  begin
    insert into players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
    values ('33000000-0000-4000-8000-000000000003', '23000000-0000-4000-8000-000000000001', 'Intruso', 50, 50, 50, '⚽', '#000000');
    raise exception 'another account inserted a player into a foreign roster';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into rosters(id, owner_id, name) values ('23000000-0000-4000-8000-000000000009', '13000000-0000-0000-0000-000000000001', 'Ajeno');
    raise exception 'another account created a roster for someone else';
  exception when insufficient_privilege then null;
  end;
  insert into rosters(id, owner_id, name) values ('23000000-0000-4000-8000-000000000001', '13000000-0000-0000-0000-000000000002', 'Robo')
  on conflict (id) do nothing;
  -- RLS checks the proposed row before conflict detection, so this is denied, not ignored.
  begin
    insert into players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
    values ('33000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', 'Pisado', 1, 1, 1, '⚽', '#000000')
    on conflict (id) do nothing;
    raise exception 'another account reused a foreign player id';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from rosters where id = '23000000-0000-4000-8000-000000000001') then raise exception 'foreign roster became visible'; end if;
end
$test$;

reset role;
do $test$
begin
  if (select owner_id from fulbo_parejo.rosters where id = '23000000-0000-4000-8000-000000000001') <> '13000000-0000-0000-0000-000000000001'
    or (select name from fulbo_parejo.rosters where id = '23000000-0000-4000-8000-000000000001') <> 'Mi plantel' then
    raise exception 'conflicting insert changed the roster';
  end if;
  if (select name from fulbo_parejo.players where id = '33000000-0000-4000-8000-000000000001') <> 'Ana' then
    raise exception 'conflicting insert overwrote a player';
  end if;
end
$test$;

-- 4. Visitors without a session (anon) cannot write at all: guest mode never reaches the server.
set local role anon;
do $test$
begin
  begin
    insert into fulbo_parejo.rosters(owner_id, name) values ('13000000-0000-0000-0000-000000000001', 'Anon');
    raise exception 'anon inserted a roster';
  exception when insufficient_privilege then null;
  end;
end
$test$;
reset role;
rollback;
select 'guest_roster_import: ok' as result;
