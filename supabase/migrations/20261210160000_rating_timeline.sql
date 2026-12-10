-- Legacy matches keep their original ordering; a shared sequence orders all
-- subsequent rating events and results, including writes in the same transaction.
create sequence fulbo_parejo.rating_timeline_order as bigint;
alter table fulbo_parejo.matches add column rating_order bigint;

create table fulbo_parejo.player_rating_events (
  rating_order bigint primary key,
  roster_id uuid not null references fulbo_parejo.rosters(id) on delete cascade,
  player_id uuid not null references fulbo_parejo.players(id) on delete cascade,
  base_before numeric(5, 2),
  base_after numeric(5, 2),
  check ((base_before is null) = (base_after is null))
);
comment on table fulbo_parejo.player_rating_events is
  'Ordered rating changes. A NULL base pair is an explicit learning reset.';
create index player_rating_events_roster_player_idx
  on fulbo_parejo.player_rating_events(roster_id, player_id, rating_order);
alter table fulbo_parejo.player_rating_events enable row level security;
revoke all on fulbo_parejo.player_rating_events from public, anon, authenticated;
revoke all on sequence fulbo_parejo.rating_timeline_order from public, anon, authenticated;

create function fulbo_parejo.lock_rating_timeline(p_roster_id uuid)
returns void language sql strict set search_path = pg_catalog as $$
  select pg_advisory_xact_lock(hashtextextended('fulbo_parejo.rating:' || p_roster_id::text, 0));
$$;
revoke execute on function fulbo_parejo.lock_rating_timeline(uuid) from public, anon, authenticated;

create function fulbo_parejo.update_roster_player(
  p_player_id uuid,
  p_name text,
  p_base_rating numeric,
  p_preferred_position text,
  p_icon text,
  p_color text,
  p_secondary_position text default null,
  p_set_secondary_position boolean default false
)
returns setof fulbo_parejo.players
language plpgsql security definer set search_path = fulbo_parejo as $$
declare
  v_roster_id uuid;
  v_previous_base numeric(5, 2);
  v_new_base numeric(5, 2);
begin
  select roster_id into v_roster_id from players where id = p_player_id;
  perform lock_rating_timeline(v_roster_id);
  if v_roster_id is null or not can_write_roster(v_roster_id) then
    raise exception 'Jugador no encontrado o sin permiso.' using errcode = '42501';
  end if;
  select base_rating into v_previous_base from players
    where id = p_player_id and roster_id = v_roster_id for update;
  if not found then
    raise exception 'Jugador no encontrado o sin permiso.' using errcode = '42501';
  end if;
  if p_base_rating is not null and not (p_base_rating between 0 and 100) then
    raise exception 'La media inicial debe estar entre 0 y 100.';
  end if;
  v_new_base := coalesce(p_base_rating, v_previous_base);
  if v_new_base <> v_previous_base then
    insert into player_rating_events(rating_order, roster_id, player_id, base_before, base_after)
    values (nextval('fulbo_parejo.rating_timeline_order'), v_roster_id, p_player_id, v_previous_base, v_new_base);
  end if;
  return query
    update players set
      name = trim(p_name),
      base_rating = v_new_base,
      learned_rating = players.learned_rating + (v_new_base - v_previous_base),
      preferred_position = p_preferred_position,
      secondary_position = case when p_set_secondary_position then p_secondary_position else players.secondary_position end,
      icon = p_icon,
      color = p_color
    where id = p_player_id returning players.*;
end;
$$;

create function fulbo_parejo.reset_player_learning(p_player_id uuid)
returns setof fulbo_parejo.players
language plpgsql security definer set search_path = fulbo_parejo as $$
declare
  v_roster_id uuid;
begin
  select roster_id into v_roster_id from players where id = p_player_id;
  perform lock_rating_timeline(v_roster_id);
  if v_roster_id is null or not can_write_roster(v_roster_id) then
    raise exception 'Jugador no encontrado o sin permiso.' using errcode = '42501';
  end if;
  return query
    update players set learned_rating = base_rating
    where id = p_player_id and roster_id = v_roster_id returning players.*;
  if not found then
    raise exception 'Jugador no encontrado o sin permiso.' using errcode = '42501';
  end if;
  insert into player_rating_events(rating_order, roster_id, player_id)
  values (nextval('fulbo_parejo.rating_timeline_order'), v_roster_id, p_player_id);
end;
$$;

revoke execute on function fulbo_parejo.update_roster_player(uuid, text, numeric, text, text, text, text, boolean) from public, anon;
revoke execute on function fulbo_parejo.reset_player_learning(uuid) from public, anon;
grant execute on function fulbo_parejo.update_roster_player(uuid, text, numeric, text, text, text, text, boolean) to authenticated;
grant execute on function fulbo_parejo.reset_player_learning(uuid) to authenticated;

-- Archive and position-only consumers can keep their narrow table writes. Rating
-- updates must use the timeline; allowing old clients to overwrite learned/seed
-- directly would make successful replays depend on the client version.
revoke update on fulbo_parejo.players from authenticated;
grant update (name, preferred_position, secondary_position, icon, color, archived_at)
  on fulbo_parejo.players to authenticated;

create or replace function fulbo_parejo.manage_match_history(
  p_match_id uuid,
  p_action text,
  p_outcome text default null,
  p_goal_difference integer default null
)
returns void
language plpgsql security definer set search_path = fulbo_parejo as $$
declare
  v_roster_id uuid;
  v_event record;
  v_team_one numeric;
  v_team_two numeric;
  v_expected_one numeric;
  v_observed_one numeric;
  v_multiplier numeric;
  v_delta numeric;
begin
  select roster_id into v_roster_id from matches where id = p_match_id;
  perform lock_rating_timeline(v_roster_id);
  if v_roster_id is null or not can_write_roster(v_roster_id) then
    raise exception 'Partido no encontrado o sin permiso.';
  end if;

  if p_action = 'edit' then
    if p_outcome not in ('team_one', 'team_two', 'draw') then raise exception 'Resultado inválido.'; end if;
    if p_goal_difference is not null and p_goal_difference < 0 then raise exception 'La diferencia de goles no puede ser negativa.'; end if;
    update match_results set outcome = p_outcome, goal_difference = p_goal_difference where match_id = p_match_id;
    if not found then raise exception 'El partido no tiene resultado para editar.'; end if;
  elsif p_action = 'delete' then
    delete from matches where id = p_match_id;
    if not found then raise exception 'Partido no encontrado o sin permiso.'; end if;
  else
    raise exception 'Acción inválida.';
  end if;

  -- A base edit is a point in the timeline, not a rewrite of prior team strength.
  update players set learned_rating = elo_seed,
    base_rating = coalesce((
      select base_before from player_rating_events
      where roster_id = v_roster_id and player_id = players.id and base_before is not null
      order by rating_order limit 1
    ), base_rating)
  where roster_id = v_roster_id;

  for v_event in
    select m.rating_order, m.created_at, m.id, m.rating_scale, r.outcome, r.goal_difference,
      null::uuid as player_id, null::numeric as base_before, null::numeric as base_after
    from matches m join match_results r on r.match_id = m.id
    where m.roster_id = v_roster_id and m.status = 'completed'
    union all
    select e.rating_order, null, null, null, null, null, e.player_id, e.base_before, e.base_after
    from player_rating_events e where e.roster_id = v_roster_id
    order by rating_order nulls first, created_at, id
  loop
    if v_event.player_id is not null then
      if v_event.base_after is null then
        update players set learned_rating = base_rating where id = v_event.player_id;
      else
        update players set base_rating = v_event.base_after,
          learned_rating = learned_rating + (v_event.base_after - v_event.base_before)
        where id = v_event.player_id;
      end if;
      continue;
    end if;

    select avg(players.base_rating * 0.4 + players.learned_rating * 0.6) filter (where mp.team = 1),
           avg(players.base_rating * 0.4 + players.learned_rating * 0.6) filter (where mp.team = 2)
    into v_team_one, v_team_two
    from players join match_participants mp on mp.player_id = players.id where mp.match_id = v_event.id;
    if v_team_one is null or v_team_two is null then raise exception 'El partido % no tiene equipos completos.', v_event.id; end if;
    v_expected_one := 1 / (1 + power(10::numeric, (v_team_two - v_team_one) / (v_event.rating_scale / 4.0)));
    v_observed_one := case v_event.outcome when 'team_one' then 1 when 'team_two' then 0 else 0.5 end;
    v_multiplier := case when coalesce(v_event.goal_difference, 0) > 0 then least(1.5::numeric, 1 + log(2::numeric, v_event.goal_difference) * 0.15) else 1 end;
    v_delta := v_event.rating_scale * 0.024 * v_multiplier * (v_observed_one - v_expected_one);
    update match_participants set rating_offset = case
      when team = 1 then v_delta * (1 + 0.25 * performance_rating * sign(v_delta))
      else -v_delta * (1 + 0.25 * performance_rating * sign(-v_delta))
    end where match_id = v_event.id;
    update players set learned_rating = learned_rating + mp.rating_offset
    from match_participants mp where mp.match_id = v_event.id and players.id = mp.player_id;
  end loop;
end;
$$;

create or replace function fulbo_parejo.record_match(
  p_roster_id uuid,
  p_team_one jsonb,
  p_team_two jsonb,
  p_unassigned_player_id uuid,
  p_outcome text,
  p_goal_difference integer,
  p_performance_ratings jsonb
)
returns uuid
language plpgsql
security definer
set search_path = fulbo_parejo
as $$
declare
  v_match_id uuid;
  v_team_one_ids uuid[];
  v_team_two_ids uuid[];
  v_player_ids uuid[];
  v_team_one numeric;
  v_team_two numeric;
  v_expected_one numeric;
  v_observed_one numeric;
  v_multiplier numeric;
  v_delta numeric;
  v_rating_scale smallint;
  v_valid_player_count integer;
  v_rating_count integer;
  v_distinct_rating_count integer;
  v_matched_rating_count integer;
  v_ratings_valid boolean;
  v_player record;
begin
  perform fulbo_parejo.lock_rating_timeline(p_roster_id);
  if auth.uid() is null or not fulbo_parejo.can_write_roster(p_roster_id) then
    raise exception 'Plantel no encontrado o sin permiso.';
  end if;
  if jsonb_typeof(p_team_one) <> 'array' or jsonb_typeof(p_team_two) <> 'array' then
    raise exception 'Los equipos deben ser listas de jugadores.';
  end if;
  if p_outcome not in ('team_one', 'team_two', 'draw') then raise exception 'Resultado inválido.'; end if;
  if p_goal_difference is not null and p_goal_difference < 0 then raise exception 'La diferencia de goles no puede ser negativa.'; end if;
  if p_performance_ratings is null or jsonb_typeof(p_performance_ratings) <> 'array' then raise exception 'Las valoraciones de rendimiento son obligatorias.'; end if;

  select array_agg(value::uuid order by ordinality) into v_team_one_ids from jsonb_array_elements_text(p_team_one) with ordinality as team(value, ordinality);
  select array_agg(value::uuid order by ordinality) into v_team_two_ids from jsonb_array_elements_text(p_team_two) with ordinality as team(value, ordinality);
  if coalesce(cardinality(v_team_one_ids), 0) < 1 or cardinality(v_team_one_ids) <> cardinality(v_team_two_ids) then raise exception 'Los equipos deben tener la misma cantidad de jugadores.'; end if;
  v_player_ids := v_team_one_ids || v_team_two_ids;
  if (select count(*) from unnest(v_player_ids) as player_id) <> cardinality(v_player_ids) then raise exception 'Un jugador no puede estar en ambos equipos.'; end if;

  select count(*) into v_valid_player_count from fulbo_parejo.players where roster_id = p_roster_id and archived_at is null and id = any(v_player_ids);
  if v_valid_player_count <> cardinality(v_player_ids) then raise exception 'Todos los jugadores deben ser activos y pertenecer al plantel.'; end if;
  if p_unassigned_player_id is not null and (p_unassigned_player_id = any(v_player_ids) or not exists (
    select 1 from fulbo_parejo.players where id = p_unassigned_player_id and roster_id = p_roster_id and archived_at is null
  )) then raise exception 'El jugador no asignado debe ser activo, pertenecer al plantel y no jugar el partido.'; end if;

  with supplied_ratings as (
    select player_id, performance_rating, goals
    from jsonb_to_recordset(p_performance_ratings) as rating(player_id uuid, performance_rating smallint, goals integer)
  ) select count(*), count(distinct player_id), coalesce(bool_and(performance_rating between -2 and 2 and (goals is null or goals >= 0)), false)
    into v_rating_count, v_distinct_rating_count, v_ratings_valid from supplied_ratings;
  with supplied_ratings as (
    select player_id from jsonb_to_recordset(p_performance_ratings) as rating(player_id uuid, performance_rating smallint, goals integer)
  ) select count(*) into v_matched_rating_count from unnest(v_player_ids) as participant(player_id) join supplied_ratings using (player_id);
  if v_rating_count <> cardinality(v_player_ids) or v_distinct_rating_count <> cardinality(v_player_ids) or v_matched_rating_count <> cardinality(v_player_ids) or not v_ratings_valid then
    raise exception 'Las valoraciones no coinciden con los jugadores del partido.';
  end if;

  for v_player in select id from fulbo_parejo.players where id = any(v_player_ids) order by id for update loop null; end loop;
  select case when exists (select 1 from fulbo_parejo.players where id = any(v_player_ids) and greatest(base_rating, learned_rating, elo_seed) > 10) then 100 else 10 end into v_rating_scale;
  select avg(base_rating * 0.4 + learned_rating * 0.6) into v_team_one from fulbo_parejo.players where id = any(v_team_one_ids);
  select avg(base_rating * 0.4 + learned_rating * 0.6) into v_team_two from fulbo_parejo.players where id = any(v_team_two_ids);
  v_expected_one := 1 / (1 + power(10::numeric, (v_team_two - v_team_one) / (v_rating_scale / 4.0)));
  v_observed_one := case p_outcome when 'team_one' then 1 when 'team_two' then 0 else 0.5 end;
  v_multiplier := case when coalesce(p_goal_difference, 0) > 0 then least(1.5::numeric, 1 + log(2::numeric, p_goal_difference) * 0.15) else 1 end;
  v_delta := v_rating_scale * 0.024 * v_multiplier * (v_observed_one - v_expected_one);

  insert into fulbo_parejo.matches (roster_id, team_size, unassigned_player_id, rating_scale, status, rating_order)
  values (p_roster_id, cardinality(v_team_one_ids), p_unassigned_player_id, v_rating_scale, 'completed', nextval('fulbo_parejo.rating_timeline_order')) returning id into v_match_id;
  with participants as (
    select player_id, 1::smallint as team, ordinal - 1 as ordinal from unnest(v_team_one_ids) with ordinality as player(player_id, ordinal)
    union all select player_id, 2::smallint as team, ordinal - 1 as ordinal from unnest(v_team_two_ids) with ordinality as player(player_id, ordinal)
  ), supplied_ratings as (
    select player_id, performance_rating, goals from jsonb_to_recordset(p_performance_ratings) as rating(player_id uuid, performance_rating smallint, goals integer)
  )
  insert into fulbo_parejo.match_participants (match_id, player_id, team, ordinal, rating_offset, performance_rating, goals)
  select v_match_id, participants.player_id, participants.team, participants.ordinal,
    case when participants.team = 1 then v_delta * (1 + 0.25 * supplied_ratings.performance_rating * sign(v_delta)) else -v_delta * (1 + 0.25 * supplied_ratings.performance_rating * sign(-v_delta)) end,
    supplied_ratings.performance_rating, supplied_ratings.goals
  from participants join supplied_ratings using (player_id);
  insert into fulbo_parejo.match_results (match_id, outcome, goal_difference) values (v_match_id, p_outcome, p_goal_difference);
  update fulbo_parejo.players set learned_rating = players.learned_rating + match_participants.rating_offset from fulbo_parejo.match_participants where match_participants.match_id = v_match_id and players.id = match_participants.player_id;
  return v_match_id;
end;
$$;
create or replace function fulbo_parejo.manage_match_history_with_performance(
  p_match_id uuid,
  p_outcome text,
  p_goal_difference integer,
  p_performance_ratings jsonb
)
returns void
language plpgsql
security definer
set search_path = fulbo_parejo
as $$
declare
  v_roster_id uuid;
  v_participant_count integer;
  v_rating_count integer;
  v_distinct_player_count integer;
  v_matched_player_count integer;
  v_ratings_valid boolean;
begin
  select roster_id into v_roster_id from fulbo_parejo.matches where id = p_match_id;
  perform fulbo_parejo.lock_rating_timeline(v_roster_id);
  if v_roster_id is null or auth.uid() is null or not fulbo_parejo.can_write_roster(v_roster_id) then raise exception 'Partido no encontrado o sin permiso.'; end if;
  if p_performance_ratings is null or jsonb_typeof(p_performance_ratings) <> 'array' then raise exception 'Las valoraciones de rendimiento son obligatorias.'; end if;
  select count(*) into v_participant_count from fulbo_parejo.match_participants where match_id = p_match_id;
  if v_participant_count = 0 then raise exception 'El partido no tiene participantes.'; end if;
  with supplied_ratings as (
    select player_id, performance_rating, goals from jsonb_to_recordset(p_performance_ratings) as rating(player_id uuid, performance_rating smallint, goals integer)
  ) select count(*), count(distinct player_id), coalesce(bool_and(performance_rating between -2 and 2 and (goals is null or goals >= 0)), false)
    into v_rating_count, v_distinct_player_count, v_ratings_valid from supplied_ratings;
  with supplied_ratings as (
    select player_id from jsonb_to_recordset(p_performance_ratings) as rating(player_id uuid, performance_rating smallint, goals integer)
  ) select count(*) into v_matched_player_count from fulbo_parejo.match_participants join supplied_ratings using (player_id) where match_id = p_match_id;
  if v_rating_count <> v_participant_count or v_distinct_player_count <> v_participant_count or v_matched_player_count <> v_participant_count or not v_ratings_valid then
    raise exception 'Las valoraciones no coinciden con los jugadores del partido.';
  end if;
  with supplied_ratings as (
    select (item->>'player_id')::uuid as player_id, (item->>'performance_rating')::smallint as performance_rating,
      (item->>'goals')::integer as goals, item ? 'goals' as includes_goals
    from jsonb_array_elements(p_performance_ratings) as input(item)
  ) update fulbo_parejo.match_participants set performance_rating = supplied_ratings.performance_rating,
    goals = case when supplied_ratings.includes_goals then supplied_ratings.goals else match_participants.goals end
  from supplied_ratings where match_participants.match_id = p_match_id and match_participants.player_id = supplied_ratings.player_id;
  perform fulbo_parejo.manage_match_history(p_match_id, 'edit', p_outcome, p_goal_difference);
end;
$$;
