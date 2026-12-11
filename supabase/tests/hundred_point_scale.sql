-- Run after hundred_point_scale_fixture.sql (see its header): the fixture is loaded
-- before 20261212110000_hundred_point_rating_scale.sql, the migration is applied
-- twice, then the rest of the chain. Checks that the legacy 10-point roster became
-- exactly the same model in 100-point units, the 100-point roster did not move,
-- and nothing on the server still behaves like a 10-point scale.
\set ON_ERROR_STOP on
begin;
create temp table scale_after as
  select 'p:' || id || ':' || f as k, f, x as v
  from fulbo_parejo.players p, lateral (values ('base', base_rating), ('learned', learned_rating), ('seed', elo_seed),
    ('prior', prior_sd), ('sd', rating_sd)) t(f, x)
  union all
  select 'q:' || mp.match_id || ':' || mp.player_id || ':' || f, f, x
  from fulbo_parejo.match_participants mp,
    lateral (values ('offset', mp.rating_offset), ('after', mp.rating_after), ('sd_after', mp.rating_sd_after)) t(f, x)
  union all
  select 'e:' || e.rating_order || ':' || f, f, x
  from fulbo_parejo.player_rating_events e,
    lateral (values ('base_before', e.base_before), ('base_after', e.base_after), ('assessed', e.assessed_rating)) t(f, x);

do $test$
declare
  legacy constant uuid := '23000000-0000-0000-0000-000000000010';
  hundred constant uuid := '23000000-0000-0000-0000-000000000100';
  empty constant uuid := '23000000-0000-0000-0000-000000000000';
  v_count integer;
  v_diff numeric;
  v_ids uuid[];
  v_match uuid;
begin
  -- 1. Legacy roster: every rating-sized value is ten times the old one. Means are
  -- stored with 8 decimals, σ and the per-match mean with 4, so those tolerate the
  -- old rounding × 10.
  select count(*), max(abs(a.v - b.v * 10) - case when b.f in ('sd', 'sd_after', 'after') then 0.0011 else 0.00001 end)
    into v_count, v_diff
  from public.scale_before b join scale_after a using (k)
  where b.roster_id = legacy and (a.v is not null or b.v is not null);
  if v_count < 150 then raise exception 'legacy fixture too small (% values)', v_count; end if;
  if v_diff > 0 then raise exception 'legacy values are not ×10 (excess %)', v_diff; end if;
  if exists (select 1 from public.scale_before b join scale_after a using (k)
             where b.roster_id = legacy and (a.v is null) <> (b.v is null)) then
    raise exception 'a legacy value appeared or disappeared';
  end if;

  -- 2. The 100-point roster is untouched (same model, same units).
  select count(*), coalesce(max(abs(a.v - b.v)), 0) into v_count, v_diff
  from public.scale_before b join scale_after a using (k)
  where b.roster_id = hundred and a.v is not null;
  if v_count < 150 or v_diff > 0.000001 then raise exception '100-point roster moved by % over % values', v_diff, v_count; end if;

  -- 3. Matchmaking order (learned rating) is unchanged in every roster.
  if exists (
    select 1 from public.scale_before_order o
    where o.ids is distinct from (select array_agg(id order by learned_rating desc, id) from fulbo_parejo.players where roster_id = o.roster_id)
  ) then raise exception 'player order changed'; end if;

  -- 4. Every match is on the 100 scale; the fixture really had 10-point matches.
  if not exists (select 1 from public.scale_before_matches where roster_id = legacy and scales = array[10::smallint]) then
    raise exception 'fixture did not create 10-point matches';
  end if;
  if exists (select 1 from fulbo_parejo.matches where rating_scale <> 100) then raise exception 'a match is still on the 10 scale'; end if;

  -- 5. Only the converted roster is marked; the scale function is constant.
  if (select rating_scale_upgraded_at is null from fulbo_parejo.rosters where id = legacy)
     or (select rating_scale_upgraded_at is not null from fulbo_parejo.rosters where id = hundred)
     or (select rating_scale_upgraded_at is not null from fulbo_parejo.rosters where id = empty) then
    raise exception 'upgrade marker is wrong';
  end if;
  if fulbo_parejo.roster_rating_scale(empty) <> 100 then raise exception 'empty roster still reports another scale'; end if;

  -- 6. The stored snapshot is a fresh full replay and an incremental replay resumes from it.
  if exists (select 1 from fulbo_parejo.roster_rating_state where roster_id in (legacy, hundred)
             and model_digest is distinct from fulbo_parejo.rating_model_digest()) then
    raise exception 'snapshot not refreshed';
  end if;
end;
$test$;

-- 7. After the migration a low-rated new roster is a 100-point roster: default σ₀ is 10,
-- a recorded match stores scale 100, and an assessment can target up to 100.
insert into auth.users(id) values ('13000000-0000-0000-0000-000000000002');
insert into fulbo_parejo.rosters(id, owner_id) values ('23000000-0000-0000-0000-000000000005', '13000000-0000-0000-0000-000000000002');
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color) values
  ('33000000-0000-0000-0000-000000000501', '23000000-0000-0000-0000-000000000005', 'Low one', 6, 6, 6, 'P', '#000000'),
  ('33000000-0000-0000-0000-000000000502', '23000000-0000-0000-0000-000000000005', 'Low two', 8, 8, 8, 'P', '#000000');
set local role authenticated;
set local request.jwt.claim.sub = '13000000-0000-0000-0000-000000000002';
do $test$
declare
  v_match uuid;
  v_sd numeric;
begin
  v_match := fulbo_parejo.record_match('23000000-0000-0000-0000-000000000005',
    '["33000000-0000-0000-0000-000000000501"]', '["33000000-0000-0000-0000-000000000502"]', null, 'draw', null,
    '[{"player_id":"33000000-0000-0000-0000-000000000501","performance_rating":0},{"player_id":"33000000-0000-0000-0000-000000000502","performance_rating":0}]');
  if (select rating_scale from fulbo_parejo.matches where id = v_match) <> 100 then raise exception 'record_match stored a 10 scale'; end if;
  v_match := fulbo_parejo.record_match_with_guests('23000000-0000-0000-0000-000000000005',
    '["33000000-0000-0000-0000-000000000501"]', '["33000000-0000-0000-0000-000000000502"]', null, 'draw', null,
    '[{"player_id":"33000000-0000-0000-0000-000000000501","performance_rating":0},{"player_id":"33000000-0000-0000-0000-000000000502","performance_rating":0}]', '[]');
  if (select rating_scale from fulbo_parejo.matches where id = v_match) <> 100 then raise exception 'record_match_with_guests stored a 10 scale'; end if;
  -- σ₀ 10 plus drift after two matches is well above the 10-point σ₀ of 1.
  select rating_sd into v_sd from fulbo_parejo.players where id = '33000000-0000-0000-0000-000000000501';
  if v_sd < 5 then raise exception 'low-rated roster replayed with 10-point constants (sd %)', v_sd; end if;
  perform fulbo_parejo.apply_rating_assessment('23000000-0000-0000-0000-000000000005',
    '[{"player_id":"33000000-0000-0000-0000-000000000501","rating":90},{"player_id":"33000000-0000-0000-0000-000000000502","rating":40}]');
end;
$test$;
reset role;

-- 9. Rollout guard: a stale tab cannot write a 10-point base into a converted roster.
do $test$
declare
  v_legacy constant uuid := '23000000-0000-0000-0000-000000000010';
  v_player constant uuid := '33000000-0000-0000-0000-000000010001';
  v_failed boolean;
begin
  begin
    insert into fulbo_parejo.players(roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
    values (v_legacy, 'Stale new', 7, 7, 7, 'P', '#000000');
    v_failed := false;
  exception when others then
    if position('de 1 a 100' in sqlerrm) = 0 then raise; end if;
    v_failed := true;
  end;
  if not v_failed then raise exception 'a 10-point base was stored in a converted roster'; end if;
  begin
    update fulbo_parejo.players set base_rating = 8 where id = v_player;
    v_failed := false;
  exception when others then
    if position('de 1 a 100' in sqlerrm) = 0 then raise; end if;
    v_failed := true;
  end;
  if not v_failed then raise exception 'a 10-point base edit was stored in a converted roster'; end if;
  -- 100-point values, unchanged bases and rosters never on 10 points still pass.
  insert into fulbo_parejo.players(roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
  values (v_legacy, 'Fresh new', 70, 70, 70, 'P', '#000000');
  update fulbo_parejo.players set base_rating = base_rating, name = name where id = v_player;
  insert into fulbo_parejo.players(roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
  values ('23000000-0000-0000-0000-000000000100', 'Low but hundred', 7, 7, 7, 'P', '#000000');
  -- After the 14-day window the guard is off.
  update fulbo_parejo.rosters set rating_scale_upgraded_at = now() - interval '15 days' where id = v_legacy;
  update fulbo_parejo.players set base_rating = 8 where id = v_player;
end;
$test$;

-- 8. No server function still infers a 10-point scale.
do $test$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'fulbo_parejo' and p.prosrc ~ 'then 100 else 10') then
    raise exception 'a function still infers the 10-point scale';
  end if;
end;
$test$;
rollback;
