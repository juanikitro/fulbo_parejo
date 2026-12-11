-- Apply the production migration chain to an isolated database before running this file.
-- Every SECURITY DEFINER function of the application schemas must list pg_temp last in its
-- search_path, so a caller's temporary table can never shadow an application table.
\set ON_ERROR_STOP on
begin;

do $catalog$
declare
  v_missing text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
  into v_missing
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where p.prosecdef and n.nspname in ('fulbo_parejo', 'match_proposal_private')
    and not exists (
      select 1 from unnest(coalesce(p.proconfig, '{}')) setting
      where setting ~ '^search_path=(.*,\s*)?pg_temp\s*$'
    );
  if v_missing is not null then
    raise exception 'security definer functions without pg_temp last in search_path: %', v_missing;
  end if;
end
$catalog$;

-- Behaviour: an attacker who owns roster A shadows `players` with a temporary table that claims
-- the victim's player belongs to roster A. reset_player_learning must still read the real table
-- and refuse.
insert into auth.users (id) values
  ('df000000-0000-4000-8000-000000000001'),
  ('df000000-0000-4000-8000-000000000002');
insert into fulbo_parejo.rosters (id, owner_id, name) values
  ('df000000-0000-4000-9000-00000000000a', 'df000000-0000-4000-8000-000000000001', 'Attacker'),
  ('df000000-0000-4000-9000-00000000000b', 'df000000-0000-4000-8000-000000000002', 'Victim');
insert into fulbo_parejo.players (id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
values ('df000000-0000-4000-a000-000000000001', 'df000000-0000-4000-9000-00000000000b', 'Victim player',
        50, 50, 50, 'P', '#000000');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'df000000-0000-4000-8000-000000000001', true);
create temp table players (like fulbo_parejo.players including defaults);
insert into players select * from fulbo_parejo.players where false;
insert into players (id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
values ('df000000-0000-4000-a000-000000000001', 'df000000-0000-4000-9000-00000000000a', 'Shadow',
        50, 50, 50, 'P', '#000000');

do $shadow$
begin
  perform fulbo_parejo.reset_player_learning('df000000-0000-4000-a000-000000000001');
  raise exception 'SHADOWED: reset_player_learning trusted a temporary players table';
exception when insufficient_privilege then
  null;
end
$shadow$;

reset role;
rollback;
select 'PASS: definer_search_path';
