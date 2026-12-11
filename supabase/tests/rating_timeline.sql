-- Apply the production migration chain to an isolated database before running this file.
begin;
insert into auth.users(id) values
  ('10000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000003');
insert into fulbo_parejo.rosters(id, owner_id) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001');
insert into fulbo_parejo.roster_access(roster_id, user_id, role) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'technical'),
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'player');
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
select ('30000000-0000-0000-0000-00000000000' || n)::uuid,
  '20000000-0000-0000-0000-000000000001', 'Player ' || n, 6, 6, 6, 'P', '#000000'
from generate_series(1, 4) n;

set local search_path = fulbo_parejo;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
-- An actual legacy row: the original calculation with non-neutral performance
-- (since 20261212110000 every match, legacy ones included, is on the 100 scale).
insert into matches(id, roster_id, team_size, status, rating_scale, created_at)
values ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1, 'completed', 100, '2026-08-01');
insert into match_participants(match_id, player_id, team, ordinal, rating_offset, performance_rating, goals)
values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1, 0, 0.15, 1, 2),
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 2, 0, -0.12, 0, 0);
insert into match_results(match_id, outcome) values ('40000000-0000-0000-0000-000000000001', 'team_one');
update players set learned_rating = case right(id::text, 1) when '1' then 6.15 else 5.88 end
where right(id::text, 1) in ('1', '2');

set local role authenticated;
do $test$
declare
  roster constant uuid := '20000000-0000-0000-0000-000000000001';
  a constant uuid := '30000000-0000-0000-0000-000000000001';
  b constant uuid := '30000000-0000-0000-0000-000000000002';
  c constant uuid := '30000000-0000-0000-0000-000000000003';
  d constant uuid := '30000000-0000-0000-0000-000000000004';
  legacy constant uuid := '40000000-0000-0000-0000-000000000001';
  ratings constant jsonb := jsonb_build_array(
    jsonb_build_object('player_id', a, 'performance_rating', 1),
    jsonb_build_object('player_id', b, 'performance_rating', 0)
  );
  neutral_cd constant jsonb := jsonb_build_array(
    jsonb_build_object('player_id', c, 'performance_rating', 0),
    jsonb_build_object('player_id', d, 'performance_rating', 0)
  );
  neutral_ac constant jsonb := jsonb_build_array(
    jsonb_build_object('player_id', a, 'performance_rating', 0),
    jsonb_build_object('player_id', c, 'performance_rating', 0, 'goals', 0)
  );
  later uuid;
  offset_after_reset numeric;
  c_rating numeric;
  d_rating numeric;
  a_before_edit numeric;
  b_before_edit numeric;
begin
  perform manage_match_history_with_performance(legacy, 'team_one', null, ratings);
  if (select goals from match_participants where match_id = legacy and player_id = a) is distinct from 2
     or (select goals from match_participants where match_id = legacy and player_id = b) is distinct from 0 then
    raise exception 'Omitting goals from an edit must preserve both a known count and zero';
  end if;
  perform manage_match_history_with_performance(legacy, 'team_one', null,
    jsonb_set(ratings, '{0,goals}', 'null'));
  if (select goals from match_participants where match_id = legacy and player_id = a) is not null then
    raise exception 'Explicit null clears a known count';
  end if;

  select learned_rating into a_before_edit from players where id = a;
  select learned_rating into b_before_edit from players where id = b;
  if a_before_edit <= 6 or b_before_edit >= 6 then
    raise exception 'The legacy winner must rise and the loser must fall';
  end if;
  perform update_roster_player(a, 'Player A', 8, 'MC', 'P', '#000000');
  if not exists (select from players where id = a and base_rating = 8 and learned_rating = a_before_edit + 2 and elo_seed = 6)
     or not exists (select from players where id = b and learned_rating = b_before_edit) then
    raise exception 'Adding two to a base must preserve the learned delta and the other player';
  end if;
  perform record_match(roster, jsonb_build_array(c), jsonb_build_array(d), null, 'team_one', null, neutral_cd);
  -- A technical member can explicitly reset; this is not a historical match deletion.
  perform set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', true);
  perform reset_player_learning(a);
  if not exists (select from players where id = a and base_rating = 8 and learned_rating = 8)
    or not exists (select from matches where id = legacy) then
    raise exception 'Reset must keep the match and discard prior learning';
  end if;
  later := record_match(roster, jsonb_build_array(a), jsonb_build_array(c), null, 'team_two', null, neutral_ac);
  if not exists (select from matches where id = later and rating_scale = 100)
     or (select goals from match_participants where match_id = later and player_id = c) is distinct from 0
     or (select goals from match_participants where match_id = later and player_id = a) is not null then
    raise exception 'Record must preserve scale and distinguish optional zero from unknown';
  end if;
  select rating_offset into offset_after_reset from match_participants where match_id = later and player_id = a;
  select learned_rating into c_rating from players where id = c;
  select learned_rating into d_rating from players where id = d;

  -- NULL base means metadata was changed from an editor that did not touch the base.
  perform update_roster_player(a, 'Player A', null, 'DC', 'P', '#000000', 'MC', true);
  if not exists (select from players where id = a and preferred_position = 'DC' and secondary_position = 'MC'
      and base_rating = 8 and learned_rating = 8 + offset_after_reset) then
    raise exception 'Position-only edits must not replace learning computed after the editor opened';
  end if;
  begin
    update players set learned_rating = 6 where id = a;
    raise exception 'A stale manager client bypassed the rating timeline';
  exception when insufficient_privilege then null;
  end;
  perform update_roster_player(a, 'Player A', 9, 'DC', 'P', '#000000');
  if not exists (select from players where id = a and secondary_position = 'MC'
      and base_rating = 9 and learned_rating = 9 + offset_after_reset) then
    raise exception 'Omitting the secondary position during a base edit must preserve the position and learning';
  end if;
  perform update_roster_player(a, 'Player A', null, 'DC', 'P', '#000000', null, true);
  if not exists (select from players where id = a and secondary_position is null
      and base_rating = 9 and learned_rating = 9 + offset_after_reset) then
    raise exception 'Explicitly clearing the secondary position must not rewrite learning';
  end if;
  perform manage_match_history(legacy, 'edit', 'team_two', null);
  if not exists (select from players where id = a and base_rating = 9 and learned_rating = 9 + offset_after_reset)
    or not exists (select from players where id = b and learned_rating > 6) then
    raise exception 'Editing a nonadjacent legacy result must respect the intervening reset, and still update the opponent';
  end if;
  perform manage_match_history(legacy, 'delete');
  if not exists (select from players where id = a and base_rating = 9 and learned_rating = 9 + offset_after_reset)
    or not exists (select from players where id = b and learned_rating = 6)
    or (select learned_rating from players where id = c) is distinct from c_rating
    or (select learned_rating from players where id = d) is distinct from d_rating
    or (select count(*) from matches where roster_id = roster) <> 2 then
    raise exception 'Deleting a nonadjacent legacy result must not undo resets or unrelated matches';
  end if;

  perform set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', true);
  begin
    perform reset_player_learning(a);
    raise exception 'Read-only member unexpectedly reset a rating';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
rollback;
