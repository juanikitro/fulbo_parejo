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
-- Roster 1: mixed matches. Rosters 2 and 3: identical roster-only twins for the regression.
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, icon, color)
select ('3' || r || '000000-0000-0000-0000-00000000000' || n)::uuid, ('22000000-0000-0000-0000-00000000000' || r)::uuid,
  'P' || n, 40 + n * 5, 40 + n * 5, 40 + n * 5, case when n = 2 then 6 else null end, 'P', '#000000'
from generate_series(1, 3) r, generate_series(1, 5) n;
update fulbo_parejo.players set base_rating = 50, learned_rating = 50, elo_seed = 50, prior_sd = null
where roster_id = '22000000-0000-0000-0000-000000000001';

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
begin
  -- 1. Regression: roster-only timelines keep the values the pre-guest replay produced
  --    (golden snapshot captured on the chain without this feature), and the new RPC
  --    with no guests is indistinguishable from record_match.
  for r in 2..3 loop
    ratings := (select jsonb_agg(jsonb_build_object('player_id', id, 'performance_rating', case when name = 'P1' then 2 when name = 'P3' then -1 else 0 end))
                from players where roster_id = (array[r2, r3])[r - 1] and name <> 'P5');
    if r = 2 then
      perform record_match(r2, (select jsonb_agg(id order by name) from players where roster_id = r2 and name in ('P1', 'P2')),
        (select jsonb_agg(id order by name) from players where roster_id = r2 and name in ('P3', 'P4')),
        (select id from players where roster_id = r2 and name = 'P5'), 'team_one', 2, ratings);
      perform record_match(r2, (select jsonb_agg(id order by name) from players where roster_id = r2 and name in ('P1', 'P3')),
        (select jsonb_agg(id order by name) from players where roster_id = r2 and name in ('P2', 'P4')),
        null, 'draw', null, ratings);
    else
      perform record_match_with_guests(r3, (select jsonb_agg(id order by name) from players where roster_id = r3 and name in ('P1', 'P2')),
        (select jsonb_agg(id order by name) from players where roster_id = r3 and name in ('P3', 'P4')),
        (select id from players where roster_id = r3 and name = 'P5'), 'team_one', 2, ratings, '[]'::jsonb);
      perform record_match_with_guests(r3, (select jsonb_agg(id order by name) from players where roster_id = r3 and name in ('P1', 'P3')),
        (select jsonb_agg(id order by name) from players where roster_id = r3 and name in ('P2', 'P4')),
        null, 'draw', null, ratings, null);
    end if;
  end loop;
  select string_agg(name || ':' || learned_rating || ':' || rating_sd, ',' order by name) into snapshot from players where roster_id = r2;
  select string_agg(name || ':' || learned_rating || ':' || rating_sd, ',' order by name) into twin from players where roster_id = r3;
  if snapshot <> 'P1:50.42338005:9.4031,P2:50.37511918:5.9979,P3:50.87209660:9.3363,P4:56.61360542:9.4031,P5:65.00000000:10.0000' then
    raise exception 'Roster-only replay drifted from the pre-guest model: %', snapshot;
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

  -- 5. Privacy: read-only members cannot record nor read guests; nobody writes guests directly.
  begin
    insert into match_guests(match_id, name, team, ordinal) values ((select id from matches where roster_id = r1 limit 1), 'Hack', 1, 9);
    raise exception 'A client inserted a guest directly';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '12000000-0000-0000-0000-000000000002', true);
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
