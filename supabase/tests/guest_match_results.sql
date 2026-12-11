-- Apply the production migration chain to an isolated database before running this file.
-- Pins official results for mixed roster + guest matches: guests are stored per match,
-- are marginalised as unknown players by the rating replay, never get rating rows,
-- and roster-only matches keep their exact previous behaviour.
begin;
insert into auth.users(id) values
  ('12000000-0000-0000-0000-000000000001'),
  ('12000000-0000-0000-0000-000000000002');
insert into fulbo_parejo.rosters(id, owner_id) values
  ('22000000-0000-0000-0000-000000000001', '12000000-0000-0000-0000-000000000001'),
  ('22000000-0000-0000-0000-000000000002', '12000000-0000-0000-0000-000000000001'),
  ('22000000-0000-0000-0000-000000000003', '12000000-0000-0000-0000-000000000001');
insert into fulbo_parejo.roster_access(roster_id, user_id, role) values
  ('22000000-0000-0000-0000-000000000001', '12000000-0000-0000-0000-000000000002', 'player');
-- Roster 1: mixed matches (five players at 50). Rosters 2 and 3: identical roster-only twins
-- (seven players, varied seeds, one narrow prior) for the differential regression.
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, icon, color)
select ('31000000-0000-0000-0000-00000000000' || n)::uuid, '22000000-0000-0000-0000-000000000001', 'P' || n, 50, 50, 50, null, 'P', '#000000'
from generate_series(1, 5) n;
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, icon, color)
select ('3' || r || '000000-0000-0000-0000-00000000000' || n)::uuid, ('22000000-0000-0000-0000-00000000000' || r)::uuid,
  'P' || n, 30 + n * 7, 30 + n * 7, 30 + n * 7, case when n = 3 then 5 end, 'P', '#000000'
from generate_series(2, 3) r, generate_series(1, 7) n;
-- Records through record_match, or through record_match_with_guests with no guests.
create function pg_temp.rec(p_new boolean, p_roster uuid, p_one jsonb, p_two jsonb, p_out uuid, p_outcome text, p_diff integer, p_ratings jsonb)
returns uuid language sql as $$
  select case when p_new then fulbo_parejo.record_match_with_guests(p_roster, p_one, p_two, p_out, p_outcome, p_diff, p_ratings, '[]'::jsonb)
         else fulbo_parejo.record_match(p_roster, p_one, p_two, p_out, p_outcome, p_diff, p_ratings) end
$$;


set local search_path = fulbo_parejo;
set local request.jwt.claim.sub = '12000000-0000-0000-0000-000000000001';
set local role authenticated;
do $test$
declare
  r1 constant uuid := '22000000-0000-0000-0000-000000000001';
  r2 constant uuid := '22000000-0000-0000-0000-000000000002';
  r3 constant uuid := '22000000-0000-0000-0000-000000000003';
  a constant uuid := '31000000-0000-0000-0000-000000000001';
  b constant uuid := '31000000-0000-0000-0000-000000000002';
  c constant uuid := '31000000-0000-0000-0000-000000000003';
  d constant uuid := '31000000-0000-0000-0000-000000000004';
  e constant uuid := '31000000-0000-0000-0000-000000000005';
  m uuid;
  snapshot text;
  twin text;
  expected numeric;
  ratings jsonb;
  guest_ratings jsonb;
  ids uuid[];
  m1 uuid;
  m2 uuid;
  rr uuid;
  parts text;
begin
  -- 1. Differential regression: a roster-only timeline with votes, goals, an assessment, a base
  --    edit, a reset, a history edit and a delete reproduces exactly the values (players and
  --    every participant row) produced on the migration chain without this feature. The new
  --    RPC with no guests is indistinguishable from record_match.
  for r in 2..3 loop
    rr := (array[r2, r3])[r - 1];
    select array_agg(id order by name) into ids from players where roster_id = rr;
    ratings := (select jsonb_agg(jsonb_build_object('player_id', i, 'performance_rating', case when i = ids[1] then 2 when i = ids[2] then -2 else 0 end,
      'goals', case when i = ids[1] then 3 end)) from unnest(ids[1:6]) i);
    m1 := pg_temp.rec(r = 3, rr, to_jsonb(ids[1:3]), to_jsonb(ids[4:6]), ids[7], 'team_one', 3, ratings);
    m2 := pg_temp.rec(r = 3, rr, jsonb_build_array(ids[1], ids[4], ids[5]), jsonb_build_array(ids[2], ids[3], ids[6]), ids[7], 'team_two', null, ratings);
    perform apply_rating_assessment(rr, jsonb_build_array(jsonb_build_object('player_id', ids[1], 'rating', 70), jsonb_build_object('player_id', ids[2], 'rating', 45)));
    perform pg_temp.rec(r = 3, rr, jsonb_build_array(ids[1], ids[7]), jsonb_build_array(ids[2], ids[3]), null, 'draw', null,
      (select jsonb_agg(jsonb_build_object('player_id', i, 'performance_rating', 1)) from unnest(array[ids[1], ids[7], ids[2], ids[3]]) i));
    perform update_roster_player(ids[3], 'P3', 55, null, 'P', '#000000');
    perform reset_player_learning(ids[1]);
    perform pg_temp.rec(r = 3, rr, to_jsonb(ids[1:2]), to_jsonb(ids[3:4]), null, 'team_one', 9,
      (select jsonb_agg(jsonb_build_object('player_id', i, 'performance_rating', -1)) from unnest(ids[1:4]) i));
    perform manage_match_history(m2, 'edit', 'team_one', 1);
    perform manage_match_history(m1, 'delete');
  end loop;
  select string_agg(name || ':' || base_rating || ':' || learned_rating || ':' || rating_sd, ',' order by name) into snapshot from players where roster_id = r2;
  select string_agg(name || ':' || base_rating || ':' || learned_rating || ':' || rating_sd, ',' order by name) into twin from players where roster_id = r3;
  select string_agg(p.rating_offset || '/' || p.rating_after || '/' || p.rating_sd_after, ',' order by m.rating_order, p.team, p.ordinal) into parts
  from match_participants p join matches m on m.id = p.match_id where m.roster_id = r2;
  if snapshot <> 'P1:37:45.28444133:9.6698,P2:44:47.11790689:4.6075,P3:55.00:53.93273779:5.1589,P4:58:49.60757882:9.5546,P5:65:64.97404431:9.8708,P6:72:72.09558897:9.8708,P7:79:75.25809142:9.6451'
     or parts <> '1.87384757/38.8738/9.8810,0.41263082/58.4126/9.8810,0.41263082/65.4126/9.8810,-1.80421428/42.1958/9.8810,0.11619894/51.1162/5.0771,-0.34299753/71.6570/9.8810,-0.75164221/62.9140/4.5353,-3.68915132/75.3108/9.6451,0.75164221/45.3538/4.5353,0.96433610/52.2863/5.1205,8.28444133/45.2844/9.6698,1.76408602/47.1179/4.6075,-2.35353055/53.9327/5.1589,-8.09082417/49.6076/9.5546' then
    raise exception 'Roster-only replay drifted from the pre-guest model: % / %', snapshot, parts;
  end if;
  if twin <> snapshot then
    raise exception 'A guest-less record_match_with_guests must equal record_match: % vs %', twin, snapshot;
  end if;

  -- 2. Mixed 2 v 2: [a, Guest Uno] beat [b, c] by 2; Guest Dos and roster e are not both allowed to sit out,
  --    so only the guest sits out here.
  guest_ratings := jsonb_build_array(
    jsonb_build_object('player_id', a, 'performance_rating', 0),
    jsonb_build_object('player_id', b, 'performance_rating', 0),
    jsonb_build_object('player_id', c, 'performance_rating', 0));
  m := record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b, c), null, 'team_one', 2, guest_ratings,
    jsonb_build_array(
      jsonb_build_object('name', '  Guest Uno ', 'team', 1, 'goals', 1),
      jsonb_build_object('name', 'Guest Dos', 'team', null)));
  if (select team_size from matches where id = m) <> 2
     or (select unassigned_player_id from matches where id = m) is not null
     or (select count(*) from match_participants where match_id = m) <> 3
     or (select count(*) from players where roster_id = r1) <> 5
     or (select string_agg(name || '/' || coalesce(team::text, '-') || '/' || ordinal || '/' || coalesce(goals::text, '-'), ',' order by name)
         from match_guests where match_id = m) <> 'Guest Dos/-/0/-,Guest Uno/1/0/1' then
    raise exception 'Guests must be stored per match, trimmed, without roster rows: %',
      (select string_agg(name || '/' || coalesce(team::text, '-') || '/' || ordinal || '/' || coalesce(goals::text, '-'), ',' order by name) from match_guests where match_id = m);
  end if;
  -- Analytical Kalman update with the guest marginalised: prior var 100 + drift 1 for the three
  -- roster players, guest var 100 at the pre-match mean (50), h = ±0.15/2, margin noise 2.5².
  expected := (101 * 0.075 * 2) / (6.25 + 0.075 ^ 2 * (3 * 101 + 100));
  if abs((select rating_offset from match_participants where match_id = m and player_id = a) - expected) > 0.000001
     or abs((select rating_offset from match_participants where match_id = m and player_id = b) + expected) > 0.000001
     or (select learned_rating from players where id = d) <> 50 or (select rating_sd from players where id = d) <> 10 then
    raise exception 'The guest must be a neutral unknown player (expected % for a, got %)', expected,
      (select rating_offset from match_participants where match_id = m and player_id = a);
  end if;

  -- 3. Replay of a mixed timeline is deterministic, and edits/deletes keep working.
  select string_agg(id || ':' || learned_rating || ':' || rating_sd, ',' order by id) into snapshot from players where roster_id = r1;
  reset role;
  perform replay_roster_ratings(r1);
  set local role authenticated;
  if snapshot <> (select string_agg(id || ':' || learned_rating || ':' || rating_sd, ',' order by id) from players where roster_id = r1) then
    raise exception 'Live recording and full replay must agree with guests';
  end if;
  perform manage_match_history(m, 'edit', 'draw', null);
  if (select learned_rating from players where id = a) <> 50 or (select learned_rating from players where id = b) <> 50 then
    raise exception 'A draw between teams with equal expected strength must not move anyone';
  end if;

  -- Timeline events after a guest match (reset, base edit, assessment) replay to the live values.
  perform reset_player_learning(a);
  perform update_roster_player(b, 'P2', 60, null, 'P', '#000000');
  perform apply_rating_assessment(r1, jsonb_build_array(jsonb_build_object('player_id', a, 'rating', 60), jsonb_build_object('player_id', c, 'rating', 40)));
  perform manage_match_history(m, 'edit', 'team_two', 3);
  select string_agg(id || ':' || learned_rating || ':' || rating_sd, ',' order by id) into snapshot from players where roster_id = r1;
  reset role;
  perform replay_roster_ratings(r1);
  set local role authenticated;
  if snapshot <> (select string_agg(id || ':' || learned_rating || ':' || rating_sd, ',' order by id) from players where roster_id = r1) then
    raise exception 'Resets, base edits and assessments after a guest match must replay to the live values';
  end if;

  -- A team made only of guests still informs the roster team.
  m := record_match_with_guests(r1, '[]'::jsonb, jsonb_build_array(d, e), null, 'team_one', null,
    jsonb_build_array(jsonb_build_object('player_id', d, 'performance_rating', 0), jsonb_build_object('player_id', e, 'performance_rating', 1, 'goals', 0)),
    jsonb_build_array(jsonb_build_object('name', 'Visita 1', 'team', 1, 'goals', 3), jsonb_build_object('name', 'Visita 2', 'team', 1)));
  if not ((select rating_offset from match_participants where match_id = m and player_id = d) < 0)
     or (select goals from match_participants where match_id = m and player_id = e) <> 0
     or (select count(*) from match_guests where match_id = m and goals is null) <> 1 then
    raise exception 'A loss against guests must lower the roster team and keep goals (0 vs null)';
  end if;
  perform manage_match_history(m, 'delete');
  if exists (select 1 from match_guests where match_id = m) then
    raise exception 'Deleting a match must delete its guests';
  end if;

  -- 4. Validation.
  begin
    perform record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b, c), null, 'draw', null, guest_ratings, '[]'::jsonb);
    raise exception 'Unequal teams were accepted';
  exception when raise_exception then
    if sqlerrm not like 'Los equipos deben tener la misma cantidad%' then raise; end if;
  end;
  begin
    perform record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b), c, 'draw', null,
      jsonb_build_array(jsonb_build_object('player_id', a, 'performance_rating', 0), jsonb_build_object('player_id', b, 'performance_rating', 0)),
      jsonb_build_array(jsonb_build_object('name', 'Sobra', 'team', null)));
    raise exception 'Two unassigned people were accepted';
  exception when raise_exception then
    if sqlerrm not like 'Solo una persona puede quedar sin asignar%' then raise; end if;
  end;
  begin
    perform record_match_with_guests(r1, '[]'::jsonb, '[]'::jsonb, null, 'draw', null, '[]'::jsonb,
      jsonb_build_array(jsonb_build_object('name', 'X', 'team', 1), jsonb_build_object('name', 'Y', 'team', 2)));
    raise exception 'A match without roster players was accepted';
  exception when raise_exception then
    if sqlerrm not like 'El partido necesita al menos un jugador del plantel%' then raise; end if;
  end;
  begin
    perform record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b), null, 'draw', null,
      jsonb_build_array(jsonb_build_object('player_id', a, 'performance_rating', 0), jsonb_build_object('player_id', b, 'performance_rating', 0)),
      jsonb_build_array(jsonb_build_object('name', '   ', 'team', 1), jsonb_build_object('name', 'Ok', 'team', 2)));
    raise exception 'A blank guest name was accepted';
  exception when raise_exception then
    if sqlerrm not like 'Los invitados necesitan%' then raise; end if;
  end;
  begin
    perform record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b), null, 'draw', null,
      jsonb_build_array(jsonb_build_object('player_id', a, 'performance_rating', 0), jsonb_build_object('player_id', b, 'performance_rating', 0)),
      jsonb_build_array(jsonb_build_object('name', repeat('x', 61), 'team', 1), jsonb_build_object('name', 'Ok', 'team', 2, 'goals', -1)));
    raise exception 'An invalid guest was accepted';
  exception when raise_exception then
    if sqlerrm not like 'Los invitados necesitan%' then raise; end if;
  end;
  begin
    perform record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b), null, 'draw', null,
      jsonb_build_array(jsonb_build_object('player_id', a, 'performance_rating', 0), jsonb_build_object('player_id', b, 'performance_rating', 0)),
      jsonb_build_array(jsonb_build_object('name', 'Tres', 'team', 3), jsonb_build_object('name', 'Ok', 'team', 2)));
    raise exception 'A guest on a third team was accepted';
  exception when raise_exception then
    if sqlerrm not like 'Los invitados necesitan%' then raise; end if;
  end;

  -- Malformed guests (missing name, non-integer team) get the validation message, not a raw SQL error.
  begin
    perform record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b), null, 'draw', null,
      jsonb_build_array(jsonb_build_object('player_id', a, 'performance_rating', 0), jsonb_build_object('player_id', b, 'performance_rating', 0)),
      '[{"team": 1}, {"name": "Ok", "team": 2}]'::jsonb);
    raise exception 'A guest without a name was accepted';
  exception when raise_exception then
    if sqlerrm not like 'Los invitados necesitan%' then raise; end if;
  end;
  begin
    perform record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b), null, 'draw', null,
      jsonb_build_array(jsonb_build_object('player_id', a, 'performance_rating', 0), jsonb_build_object('player_id', b, 'performance_rating', 0)),
      '[{"name": "Uno", "team": 1.0}, {"name": "Ok", "team": 2, "goals": 1.5}]'::jsonb);
    raise exception 'A non-integer team was accepted';
  exception when raise_exception then
    if sqlerrm not like 'Los invitados necesitan%' then raise; end if;
  end;

  -- 5. Privacy: read-only members cannot record nor read guests; nobody writes guests directly.
  begin
    insert into match_guests(match_id, name, team, ordinal) values ((select id from matches where roster_id = r1 limit 1), 'Hack', 1, 9);
    raise exception 'A client inserted a guest directly';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '12000000-0000-0000-0000-000000000002', true);
  begin
    insert into match_guests(match_id, name, team, ordinal) values ((select id from matches where roster_id = r1 limit 1), 'Hack', 1, 9);
    raise exception 'A viewer inserted a guest directly';
  exception when insufficient_privilege then null;
  end;
  begin
    update match_guests set name = 'Hack';
    raise exception 'A viewer updated guests directly';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from match_guests;
    raise exception 'A viewer deleted guests directly';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from match_guests) then
    raise exception 'A read-only member can read guests';
  end if;
  begin
    perform record_match_with_guests(r1, jsonb_build_array(a), jsonb_build_array(b), null, 'draw', null,
      jsonb_build_array(jsonb_build_object('player_id', a, 'performance_rating', 0), jsonb_build_object('player_id', b, 'performance_rating', 0)),
      '[]'::jsonb);
    raise exception 'A read-only member recorded a match';
  exception when raise_exception then
    if sqlerrm not like 'Plantel no encontrado o sin permiso%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '12000000-0000-0000-0000-000000000001', true);
  if (select count(*) from match_guests) <> 2 then
    raise exception 'The owner must read the guests of his matches';
  end if;
end;
$test$;
rollback;
