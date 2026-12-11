-- Apply the production migration chain to an isolated database before running this file.
-- Pins the Bayesian rating model: uncertainty-weighted learning, goal margins,
-- zero-sum performance votes, deterministic replay and group assessments.
begin;
insert into auth.users(id) values
  ('11000000-0000-0000-0000-000000000001'),
  ('11000000-0000-0000-0000-000000000002');
insert into fulbo_parejo.rosters(id, owner_id) values
  ('21000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001'),
  ('21000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001');
insert into fulbo_parejo.roster_access(roster_id, user_id, role) values
  ('21000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000002', 'player');
-- Roster 1: a veteran-like player (narrow prior) and a newcomer (wide prior) on the same team.
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, icon, color)
values
  ('31000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', 'Sure', 50, 50, 50, 3, 'P', '#000000'),
  ('31000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001', 'New', 50, 50, 50, 15, 'P', '#000000'),
  ('31000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000001', 'Opp1', 50, 50, 50, null, 'P', '#000000'),
  ('31000000-0000-0000-0000-000000000004', '21000000-0000-0000-0000-000000000001', 'Opp2', 50, 50, 50, null, 'P', '#000000'),
  ('31000000-0000-0000-0000-000000000005', '21000000-0000-0000-0000-000000000001', 'Bench', 50, 50, 50, null, 'P', '#000000');
-- Roster 2: four identical players to compare margins and votes.
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
select ('32000000-0000-0000-0000-00000000000' || n)::uuid, '21000000-0000-0000-0000-000000000002', 'Twin ' || n, 50, 50, 50, 'P', '#000000'
from generate_series(1, 4) n;

set local search_path = fulbo_parejo;
set local request.jwt.claim.sub = '11000000-0000-0000-0000-000000000001';
set local role authenticated;
do $test$
declare
  r1 constant uuid := '21000000-0000-0000-0000-000000000001';
  r2 constant uuid := '21000000-0000-0000-0000-000000000002';
  sure constant uuid := '31000000-0000-0000-0000-000000000001';
  newbie constant uuid := '31000000-0000-0000-0000-000000000002';
  o1 constant uuid := '31000000-0000-0000-0000-000000000003';
  o2 constant uuid := '31000000-0000-0000-0000-000000000004';
  bench constant uuid := '31000000-0000-0000-0000-000000000005';
  t1 constant uuid := '32000000-0000-0000-0000-000000000001';
  t2 constant uuid := '32000000-0000-0000-0000-000000000002';
  t3 constant uuid := '32000000-0000-0000-0000-000000000003';
  t4 constant uuid := '32000000-0000-0000-0000-000000000004';
  m uuid;
  offset_small numeric;
  offset_big numeric;
  offset_huge numeric;
  snapshot text;
  sd_before numeric;
  rating_before numeric;
  team_sum_neutral numeric;
  team_sum_voted numeric;
  neutral jsonb;
begin
  -- 1. Uncertainty: the newcomer learns faster than the sure player from the same win.
  m := record_match(r1, jsonb_build_array(sure, newbie), jsonb_build_array(o1, o2), bench, 'team_one', 3,
    jsonb_build_array(
      jsonb_build_object('player_id', sure, 'performance_rating', 0), jsonb_build_object('player_id', newbie, 'performance_rating', 0),
      jsonb_build_object('player_id', o1, 'performance_rating', 0), jsonb_build_object('player_id', o2, 'performance_rating', 0)));
  if not ((select rating_offset from match_participants where match_id = m and player_id = newbie)
        > 5 * (select rating_offset from match_participants where match_id = m and player_id = sure))
     or (select rating_offset from match_participants where match_id = m and player_id = sure) <= 0 then
    raise exception 'A wide prior must learn much faster than a narrow prior';
  end if;
  if (select rating_sd from players where id = newbie) >= 15
     or (select rating_after from match_participants where match_id = m and player_id = newbie)
        is distinct from round((select learned_rating from players where id = newbie), 4)
     or (select learned_rating from players where id = bench) <> 50
     or (select rating_sd from players where id = bench) <> 10 then
    raise exception 'Playing must shrink uncertainty and store the posterior; the bench player stays at the prior';
  end if;

  -- 2. Replay is deterministic: recomputing the timeline changes nothing.
  select string_agg(id || ':' || learned_rating || ':' || rating_sd, ',' order by id) into snapshot from players where roster_id = r1;
  reset role;
  perform replay_roster_ratings(r1);
  set local role authenticated;
  if snapshot <> (select string_agg(id || ':' || learned_rating || ':' || rating_sd, ',' order by id) from players where roster_id = r1) then
    raise exception 'Live recording and full replay must agree';
  end if;

  -- 3. Goal margins: a wider win moves more, but blowouts are capped.
  neutral := jsonb_build_array(
    jsonb_build_object('player_id', t1, 'performance_rating', 0), jsonb_build_object('player_id', t2, 'performance_rating', 0),
    jsonb_build_object('player_id', t3, 'performance_rating', 0), jsonb_build_object('player_id', t4, 'performance_rating', 0));
  m := record_match(r2, jsonb_build_array(t1, t2), jsonb_build_array(t3, t4), null, 'team_one', 1, neutral);
  select rating_offset into offset_small from match_participants where match_id = m and player_id = t1;
  perform manage_match_history_with_performance(m, 'team_one', 6, neutral);
  select rating_offset into offset_big from match_participants where match_id = m and player_id = t1;
  perform manage_match_history_with_performance(m, 'team_one', 20, neutral);
  select rating_offset into offset_huge from match_participants where match_id = m and player_id = t1;
  if not (offset_big > offset_small and offset_small > 0) or offset_huge <> offset_big then
    raise exception 'Margins must scale the update and be clamped (% / % / %)', offset_small, offset_big, offset_huge;
  end if;
  if (select sum(rating_offset) from match_participants where match_id = m) <> 0 then
    raise exception 'Equal priors must give a zero-sum update';
  end if;

  -- 4. Performance votes only redistribute credit inside each team.
  select sum(rating_offset) into team_sum_neutral from match_participants where match_id = m and team = 1;
  perform manage_match_history_with_performance(m, 'team_one', 6, jsonb_build_array(
    jsonb_build_object('player_id', t1, 'performance_rating', 2), jsonb_build_object('player_id', t2, 'performance_rating', -2),
    jsonb_build_object('player_id', t3, 'performance_rating', 1), jsonb_build_object('player_id', t4, 'performance_rating', 1)));
  select sum(rating_offset) into team_sum_voted from match_participants where match_id = m and team = 1;
  if abs(team_sum_voted - team_sum_neutral) > 0.00000002
     or not ((select rating_offset from match_participants where match_id = m and player_id = t1)
           > (select rating_offset from match_participants where match_id = m and player_id = t2))
     or (select rating_offset from match_participants where match_id = m and player_id = t3)
        <> (select rating_offset from match_participants where match_id = m and player_id = t4) then
    raise exception 'Votes must be zero-sum within a team and a unanimous team vote must change nothing';
  end if;

  -- 5. Assessment is an observation stored in the timeline, not an overwrite.
  select learned_rating, rating_sd into rating_before, sd_before from players where id = bench;
  perform apply_rating_assessment(r1, jsonb_build_array(
    jsonb_build_object('player_id', bench, 'rating', 70), jsonb_build_object('player_id', o1, 'rating', 40)));
  if not ((select learned_rating from players where id = bench) > rating_before
          and (select learned_rating from players where id = bench) < 70
          and (select rating_sd from players where id = bench) < sd_before)
     or (select learned_rating from players where id = o1) >= 50 then
    raise exception 'An assessment must pull toward the target and reduce uncertainty';
  end if;
  select string_agg(id || ':' || learned_rating, ',' order by id) into snapshot from players where roster_id = r1;
  reset role;
  perform replay_roster_ratings(r1);
  set local role authenticated;
  if snapshot <> (select string_agg(id || ':' || learned_rating, ',' order by id) from players where roster_id = r1) then
    raise exception 'Assessments must survive a replay';
  end if;

  -- 6. Validation and permissions.
  begin
    perform apply_rating_assessment(r1, jsonb_build_array(jsonb_build_object('player_id', bench, 'rating', 70)));
    raise exception 'A one-player assessment was accepted';
  exception when raise_exception then
    if sqlerrm not like 'El reajuste necesita%' then raise; end if;
  end;
  begin
    perform apply_rating_assessment(r1, jsonb_build_array(
      jsonb_build_object('player_id', bench, 'rating', 70), jsonb_build_object('player_id', t1, 'rating', 40)));
    raise exception 'A cross-roster assessment was accepted';
  exception when raise_exception then
    if sqlerrm not like 'El reajuste necesita%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '11000000-0000-0000-0000-000000000002', true);
  begin
    perform apply_rating_assessment(r1, jsonb_build_array(
      jsonb_build_object('player_id', bench, 'rating', 70), jsonb_build_object('player_id', o1, 'rating', 40)));
    raise exception 'A read-only member reassessed ratings';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
rollback;
