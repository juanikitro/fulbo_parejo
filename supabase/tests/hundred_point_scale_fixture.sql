-- Fixture for hundred_point_scale.sql. Run it on the migration chain that stops
-- BEFORE 20261211220000_hundred_point_rating_scale.sql, then apply that migration
-- (twice, to prove it is idempotent) and the rest of the chain, then run
-- hundred_point_scale.sql. It commits on purpose: the "before" snapshot must
-- survive the migration. Only for disposable test databases.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, raw_user_meta_data) values
  ('13000000-0000-0000-0000-000000000001', '{"name":"Scale owner"}');
insert into fulbo_parejo.rosters(id, owner_id, name) values
  ('23000000-0000-0000-0000-000000000010', '13000000-0000-0000-0000-000000000001', 'Legacy ten'),
  ('23000000-0000-0000-0000-000000000100', '13000000-0000-0000-0000-000000000001', 'Hundred'),
  ('23000000-0000-0000-0000-000000000000', '13000000-0000-0000-0000-000000000001', 'Empty');
-- Legacy roster: every base and seed is at most 10, some players with an explicit prior.
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, icon, color)
select ('33000000-0000-0000-0000-0000000100' || lpad(n::text, 2, '0'))::uuid, '23000000-0000-0000-0000-000000000010',
  'L' || n, 4 + n * 0.5, 4 + n * 0.5, 4 + n * 0.5, case when n % 3 = 0 then null else 0.6 + n * 0.1 end, 'P', '#000000'
from generate_series(1, 8) n;
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, icon, color)
select ('33000000-0000-0000-0000-0000001000' || lpad(n::text, 2, '0'))::uuid, '23000000-0000-0000-0000-000000000100',
  'H' || n, 40 + n * 5, 40 + n * 5, 40 + n * 5, case when n % 3 = 0 then null else 6 + n end, 'P', '#000000'
from generate_series(1, 8) n;

set local role authenticated;
set local request.jwt.claim.sub = '13000000-0000-0000-0000-000000000001';
do $fixture$
declare
  v_roster uuid;
  v_ids uuid[];
  v_step integer;
  v_one jsonb;
  v_two jsonb;
  v_votes jsonb;
begin
  foreach v_roster in array array['23000000-0000-0000-0000-000000000010', '23000000-0000-0000-0000-000000000100']::uuid[] loop
    select array_agg(id order by id) into v_ids from fulbo_parejo.players where roster_id = v_roster;
    for v_step in 1..6 loop
      v_one := to_jsonb(array[v_ids[1 + (v_step % 8)], v_ids[1 + ((v_step + 3) % 8)], v_ids[1 + ((v_step + 5) % 8)]]);
      v_two := to_jsonb(array[v_ids[1 + ((v_step + 1) % 8)], v_ids[1 + ((v_step + 2) % 8)], v_ids[1 + ((v_step + 6) % 8)]]);
      select jsonb_agg(jsonb_build_object('player_id', id, 'performance_rating', ((ord + v_step) % 5) - 2, 'goals', null))
        into v_votes from jsonb_array_elements_text(v_one || v_two) with ordinality t(id, ord);
      perform fulbo_parejo.record_match(v_roster, v_one, v_two, null,
        (array['team_one', 'team_two', 'draw'])[1 + v_step % 3], case when v_step % 2 = 0 then v_step else null end, v_votes);
    end loop;
    -- A guest match, a base edit, a reset and an assessment: every timeline item type.
    perform fulbo_parejo.record_match_with_guests(v_roster, to_jsonb(array[v_ids[1], v_ids[2]]), to_jsonb(array[v_ids[3]]), null,
      'team_two', 2, jsonb_build_array(
        jsonb_build_object('player_id', v_ids[1], 'performance_rating', 0, 'goals', 1),
        jsonb_build_object('player_id', v_ids[2], 'performance_rating', 1, 'goals', null),
        jsonb_build_object('player_id', v_ids[3], 'performance_rating', -1, 'goals', 2)),
      '[{"name":"Invitado","team":2,"goals":1}]'::jsonb);
    perform fulbo_parejo.update_roster_player(v_ids[4], 'Edited', case when v_roster = '23000000-0000-0000-0000-000000000010' then 7.5 else 75 end, null, 'P', '#000000');
    perform fulbo_parejo.reset_player_learning(v_ids[5]);
    perform fulbo_parejo.apply_rating_assessment(v_roster, jsonb_build_array(
      jsonb_build_object('player_id', v_ids[6], 'rating', case when v_roster = '23000000-0000-0000-0000-000000000010' then 8.25 else 82.5 end),
      jsonb_build_object('player_id', v_ids[7], 'rating', case when v_roster = '23000000-0000-0000-0000-000000000010' then 5.5 else 55 end)));
    perform fulbo_parejo.record_match(v_roster, to_jsonb(array[v_ids[6]]), to_jsonb(array[v_ids[8]]), null, 'team_one', 3,
      jsonb_build_array(jsonb_build_object('player_id', v_ids[6], 'performance_rating', 0, 'goals', null),
                        jsonb_build_object('player_id', v_ids[8], 'performance_rating', 0, 'goals', null)));
  end loop;
end;
$fixture$;
reset role;

-- Every rating-sized stored value before the migration.
create table public.scale_before as
  select 'p:' || id || ':' || f as k, p.roster_id, f, x as v
  from fulbo_parejo.players p, lateral (values ('base', base_rating), ('learned', learned_rating), ('seed', elo_seed),
    ('prior', prior_sd), ('sd', rating_sd)) t(f, x)
  where p.roster_id in ('23000000-0000-0000-0000-000000000010', '23000000-0000-0000-0000-000000000100')
  union all
  select 'q:' || mp.match_id || ':' || mp.player_id || ':' || f, m.roster_id, f, x
  from fulbo_parejo.match_participants mp join fulbo_parejo.matches m on m.id = mp.match_id,
    lateral (values ('offset', mp.rating_offset), ('after', mp.rating_after), ('sd_after', mp.rating_sd_after)) t(f, x)
  where m.roster_id in ('23000000-0000-0000-0000-000000000010', '23000000-0000-0000-0000-000000000100')
  union all
  select 'e:' || e.rating_order || ':' || f, e.roster_id, f, x
  from fulbo_parejo.player_rating_events e,
    lateral (values ('base_before', e.base_before), ('base_after', e.base_after), ('assessed', e.assessed_rating)) t(f, x)
  where e.roster_id in ('23000000-0000-0000-0000-000000000010', '23000000-0000-0000-0000-000000000100');
-- The order the matchmaking uses (learned rating, the operational rating).
create table public.scale_before_order as
  select roster_id, array_agg(id order by learned_rating desc, id) as ids
  from fulbo_parejo.players group by roster_id;
create table public.scale_before_matches as
  select roster_id, array_agg(distinct rating_scale) as scales from fulbo_parejo.matches group by roster_id;
commit;
