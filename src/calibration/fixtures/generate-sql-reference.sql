-- Regenerates sql-replay-reference.json: a synthetic roster replayed by the real
-- SQL model, exported with docs/rating-calibration-export.sql. Run on a disposable
-- database with the full migration chain applied:
--   psql -At -v roster=23000000-0000-0000-0000-000000000001 -f generate-sql-reference.sql -f ../../../docs/rating-calibration-export.sql
insert into auth.users(id) values ('13000000-0000-0000-0000-000000000001');
insert into fulbo_parejo.rosters(id, owner_id) values ('23000000-0000-0000-0000-000000000001', '13000000-0000-0000-0000-000000000001');
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, icon, color)
select ('33000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, '23000000-0000-0000-0000-000000000001',
  'P' || n, 35 + n * 3, 35 + n * 3, 35 + n * 3, case when n % 3 = 0 then null else 2 + n end, 'P', '#000000'
from generate_series(1, 10) n;
select setseed(0.7);
do $$
declare
  v_roster uuid := '23000000-0000-0000-0000-000000000001';
  v_match uuid;
  v_size integer;
  v_outcome text;
  i integer;
begin
  for i in 1..40 loop
    v_size := 2 + floor(random() * 3)::integer;
    v_outcome := (array['team_one', 'team_two', 'draw'])[1 + floor(random() * 3)::integer];
    insert into fulbo_parejo.matches(roster_id, team_size, status, rating_order, rating_scale)
    values (v_roster, v_size, 'completed', nextval('fulbo_parejo.rating_timeline_order'), 100) returning id into v_match;
    insert into fulbo_parejo.match_participants(match_id, player_id, team, ordinal, rating_offset, performance_rating)
    select v_match, id, case when rn <= v_size then 1 else 2 end, case when rn <= v_size then rn - 1 else rn - v_size - 1 end,
      0, (floor(random() * 5) - 2)::smallint
    from (select id, row_number() over (order by random()) rn from fulbo_parejo.players where roster_id = v_roster) z
    where rn <= 2 * v_size;
    if i % 7 = 0 then
      insert into fulbo_parejo.match_guests(match_id, name, team, ordinal) values (v_match, 'Guest', 1 + i % 2, 0);
    end if;
    insert into fulbo_parejo.match_results(match_id, outcome, goal_difference)
    values (v_match, v_outcome, case when v_outcome = 'draw' then 0 when i % 5 = 0 then null else floor(random() * 9)::integer end);
    if i = 12 then
      insert into fulbo_parejo.player_rating_events(rating_order, roster_id, player_id, assessed_rating)
      values (nextval('fulbo_parejo.rating_timeline_order'), v_roster, '33000000-0000-0000-0000-000000000004', 70);
    elsif i = 20 then
      insert into fulbo_parejo.player_rating_events(rating_order, roster_id, player_id, base_before, base_after)
      values (nextval('fulbo_parejo.rating_timeline_order'), v_roster, '33000000-0000-0000-0000-000000000002', 41, 46);
      update fulbo_parejo.players set base_rating = 46 where id = '33000000-0000-0000-0000-000000000002';
    elsif i = 28 then
      insert into fulbo_parejo.player_rating_events(rating_order, roster_id, player_id)
      values (nextval('fulbo_parejo.rating_timeline_order'), v_roster, '33000000-0000-0000-0000-000000000007');
    end if;
  end loop;
  perform fulbo_parejo.replay_roster_ratings(v_roster);
end $$;
