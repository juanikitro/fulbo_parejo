-- Apply the production migration chain to an isolated database before running this file.
-- Account deletion (Play Store requirement): owned rosters pass to the oldest
-- technical member, or are deleted when nobody else manages them; access to
-- other rosters is removed; the auth user is deleted. Fixture writes roll back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, raw_user_meta_data) values
  ('ad000000-0000-4000-8000-000000000001', '{"full_name": "Leaving Owner"}'),
  ('ad000000-0000-4000-8000-000000000002', '{"full_name": "Oldest Technical"}'),
  ('ad000000-0000-4000-8000-000000000003', '{"name": "Newer Technical"}'),
  ('ad000000-0000-4000-8000-000000000004', '{}'),
  ('ad000000-0000-4000-8000-000000000005', '{"full_name": "Other Owner"}');

-- A: shared with two technicals and a player -> transferred to the oldest technical.
-- B: shared only with a player -> deleted.
-- C: not shared, with players and a recorded match -> deleted with its data.
-- D: owned by someone else, the leaving user is a technical -> kept, access removed.
insert into fulbo_parejo.rosters (id, owner_id, name) values
  ('ad000000-0000-4000-9000-00000000000a', 'ad000000-0000-4000-8000-000000000001', 'Shared roster'),
  ('ad000000-0000-4000-9000-00000000000b', 'ad000000-0000-4000-8000-000000000001', 'Players only'),
  ('ad000000-0000-4000-9000-00000000000c', 'ad000000-0000-4000-8000-000000000001', 'Private roster'),
  ('ad000000-0000-4000-9000-00000000000d', 'ad000000-0000-4000-8000-000000000005', 'Someone else');
insert into fulbo_parejo.roster_access (roster_id, user_id, role, created_at) values
  ('ad000000-0000-4000-9000-00000000000a', 'ad000000-0000-4000-8000-000000000003', 'technical', '2026-01-02'),
  ('ad000000-0000-4000-9000-00000000000a', 'ad000000-0000-4000-8000-000000000002', 'technical', '2026-01-01'),
  ('ad000000-0000-4000-9000-00000000000a', 'ad000000-0000-4000-8000-000000000004', 'player', '2025-12-01'),
  ('ad000000-0000-4000-9000-00000000000b', 'ad000000-0000-4000-8000-000000000004', 'player', '2026-01-01'),
  ('ad000000-0000-4000-9000-00000000000d', 'ad000000-0000-4000-8000-000000000001', 'technical', '2026-01-01');
insert into fulbo_parejo.players (id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
select ('ad000000-0000-4000-a000-00000000000' || n)::uuid, 'ad000000-0000-4000-9000-00000000000c', 'P' || n, 50, 50, 50, 'P', '#000000'
from generate_series(1, 4) n;
insert into fulbo_parejo.player_elo_backup (player_id, roster_id, base_rating, learned_rating, elo_seed, backed_up_at)
values ('ad000000-0000-4000-a000-000000000001', 'ad000000-0000-4000-9000-00000000000c', 50, 50, 50, now());

set local role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-4000-8000-000000000001', true);
do $match$
begin
  perform fulbo_parejo.record_match('ad000000-0000-4000-9000-00000000000c',
    '["ad000000-0000-4000-a000-000000000001", "ad000000-0000-4000-a000-000000000002"]'::jsonb,
    '["ad000000-0000-4000-a000-000000000003", "ad000000-0000-4000-a000-000000000004"]'::jsonb,
    null, 'team_one', 1,
    (select jsonb_agg(jsonb_build_object('player_id', ('ad000000-0000-4000-a000-00000000000' || n)::uuid, 'performance_rating', 0))
     from generate_series(1, 4) n));
end;
$match$;

-- Preview: one row per roster, with the outcome the deletion will apply.
do $preview$
declare
  v_rows text;
begin
  select string_agg(roster_name || '=' || outcome || coalesce(':' || new_owner_name, ''), ', ' order by roster_name)
  into v_rows from fulbo_parejo.account_deletion_preview();
  if v_rows is distinct from 'Players only=delete, Private roster=delete, Shared roster=transfer:Oldest Technical, Someone else=leave' then
    raise exception 'Unexpected deletion preview: %', v_rows;
  end if;
end;
$preview$;

-- Another user only previews their own rosters.
select set_config('request.jwt.claim.sub', 'ad000000-0000-4000-8000-000000000005', true);
do $other_preview$
begin
  if (select string_agg(roster_name || '=' || outcome, ', ') from fulbo_parejo.account_deletion_preview()) is distinct from 'Someone else=transfer' then
    raise exception 'Preview leaked or missed rosters for another user';
  end if;
end;
$other_preview$;

-- The confirmation word is required.
select set_config('request.jwt.claim.sub', 'ad000000-0000-4000-8000-000000000001', true);
do $confirmation$
begin
  begin
    perform fulbo_parejo.delete_my_account('borrar mi cuenta');
    raise exception 'delete_my_account accepted a wrong confirmation';
  exception when others then
    if sqlerrm not like 'Confirmación inválida%' then raise; end if;
  end;
end;
$confirmation$;

-- Without a signed-in user nothing is deleted.
select set_config('request.jwt.claim.sub', '', true);
do $anonymous$
begin
  begin
    perform fulbo_parejo.delete_my_account('BORRAR');
    raise exception 'delete_my_account ran without a signed-in user';
  exception when others then
    if sqlerrm not like 'Tenés que iniciar sesión%' then raise; end if;
  end;
end;
$anonymous$;
reset role;

do $grants$
begin
  if has_function_privilege('anon', 'fulbo_parejo.delete_my_account(text)', 'execute')
     or has_function_privilege('anon', 'fulbo_parejo.account_deletion_preview()', 'execute') then
    raise exception 'anon can execute account deletion functions';
  end if;
  if not has_function_privilege('authenticated', 'fulbo_parejo.delete_my_account(text)', 'execute')
     or not has_function_privilege('authenticated', 'fulbo_parejo.account_deletion_preview()', 'execute') then
    raise exception 'authenticated cannot execute account deletion functions';
  end if;
end;
$grants$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'ad000000-0000-4000-8000-000000000001', true);
select fulbo_parejo.delete_my_account('BORRAR');
reset role;

do $after$
begin
  if exists (select 1 from auth.users where id = 'ad000000-0000-4000-8000-000000000001') then
    raise exception 'The auth user was not deleted';
  end if;
  if (select owner_id from fulbo_parejo.rosters where id = 'ad000000-0000-4000-9000-00000000000a') is distinct from 'ad000000-0000-4000-8000-000000000002' then
    raise exception 'The shared roster did not pass to the oldest technical member';
  end if;
  if exists (select 1 from fulbo_parejo.roster_access where roster_id = 'ad000000-0000-4000-9000-00000000000a' and user_id = 'ad000000-0000-4000-8000-000000000002') then
    raise exception 'The new owner kept a duplicate access row';
  end if;
  if (select string_agg(user_id::text || ':' || role, ',' order by user_id) from fulbo_parejo.roster_access where roster_id = 'ad000000-0000-4000-9000-00000000000a')
     is distinct from 'ad000000-0000-4000-8000-000000000003:technical,ad000000-0000-4000-8000-000000000004:player' then
    raise exception 'The other members of the transferred roster changed';
  end if;
  if exists (select 1 from fulbo_parejo.rosters where id in ('ad000000-0000-4000-9000-00000000000b', 'ad000000-0000-4000-9000-00000000000c')) then
    raise exception 'Rosters nobody else manages were not deleted';
  end if;
  if exists (select 1 from fulbo_parejo.players where roster_id = 'ad000000-0000-4000-9000-00000000000c')
     or exists (select 1 from fulbo_parejo.matches where roster_id = 'ad000000-0000-4000-9000-00000000000c') then
    raise exception 'Deleted roster data remained';
  end if;
  if exists (select 1 from fulbo_parejo.player_elo_backup where roster_id = 'ad000000-0000-4000-9000-00000000000c') then
    raise exception 'Elo backup rows of a deleted roster remained';
  end if;
  if not exists (select 1 from fulbo_parejo.rosters where id = 'ad000000-0000-4000-9000-00000000000d' and owner_id = 'ad000000-0000-4000-8000-000000000005')
     or exists (select 1 from fulbo_parejo.roster_access where roster_id = 'ad000000-0000-4000-9000-00000000000d') then
    raise exception 'The roster owned by someone else changed beyond removing access';
  end if;
end;
$after$;

rollback;
\echo 'account_deletion.sql: all checks passed'
