-- Bayesian player ratings: a full-covariance Kalman filter (the exact sequential
-- form of ridge regression with the initial rating as prior) replayed over the
-- whole roster timeline. learned_rating becomes the posterior mean and rating_sd
-- its uncertainty. Every rating write path ends in one deterministic replay, so
-- live writes and historical edits always agree. See docs/bayesian-ratings.md.

-- Keep the last Elo values so the switch can be inspected or rolled back by hand.
create table fulbo_parejo.player_elo_backup as
  select id as player_id, roster_id, base_rating, learned_rating, elo_seed, now() as backed_up_at
  from fulbo_parejo.players;
create table fulbo_parejo.match_participant_elo_backup as
  select match_id, player_id, rating_offset, now() as backed_up_at
  from fulbo_parejo.match_participants;
alter table fulbo_parejo.player_elo_backup enable row level security;
alter table fulbo_parejo.match_participant_elo_backup enable row level security;
revoke all on fulbo_parejo.player_elo_backup, fulbo_parejo.match_participant_elo_backup
  from public, anon, authenticated;

alter table fulbo_parejo.players
  add column prior_sd numeric check (prior_sd is null or prior_sd between 0.01 and 100),
  add column rating_sd numeric check (rating_sd is null or rating_sd >= 0);
comment on column fulbo_parejo.players.prior_sd is
  'Uncertainty (standard deviation) of the initial rating. NULL means 10% of the roster scale.';
comment on column fulbo_parejo.players.rating_sd is
  'Posterior standard deviation after the last replay.';

alter table fulbo_parejo.match_participants
  add column rating_after numeric,
  add column rating_sd_after numeric;
comment on column fulbo_parejo.match_participants.rating_after is
  'Posterior mean of the player right after this match.';

alter table fulbo_parejo.player_rating_events
  add column assessed_rating numeric,
  add constraint player_rating_events_assessment_check
    check (assessed_rating is null or (base_before is null and base_after is null));
comment on table fulbo_parejo.player_rating_events is
  'Ordered rating changes: a base pair is a base edit, an assessed rating is a group ranking observation, and an all-NULL row is an explicit learning reset.';

create function fulbo_parejo.roster_rating_scale(p_roster_id uuid)
returns smallint language sql stable set search_path = fulbo_parejo as $$
  select case when exists (
    select 1 from players where roster_id = p_roster_id and greatest(base_rating, elo_seed) > 10
  ) then 100::smallint else 10::smallint end;
$$;
revoke execute on function fulbo_parejo.roster_rating_scale(uuid) from public, anon, authenticated;

-- Model (100-point scale; every rating-sized constant is multiplied by scale/100):
--   theta_i ~ N(elo_seed_i, prior_sd_i^2)                       prior = initial rating
--   theta_i(t+1) = theta_i(t) + N(0, 1.0^2) per match played    form drift
--   margin = 0.15 * (mean(theta_A) - mean(theta_B)) + N(0, 2.5^2) goals
--   performance votes, centred within each team, nudge credit without inflating the scale
--   an assessment is a direct observation theta_i = target + N(0, 5^2)
create function fulbo_parejo.replay_roster_ratings(p_roster_id uuid)
returns void
language plpgsql security definer set search_path = fulbo_parejo as $$
declare
  v_scale double precision := roster_rating_scale(p_roster_id);
  v_f double precision := v_scale / 100.0;
  c_goals_per_point double precision := 0.15 / v_f;
  c_margin_var double precision := 2.5 ^ 2;
  c_drift_var double precision := (1.0 * v_f) ^ 2;
  c_unknown_margin double precision := 1.5;
  c_margin_clamp double precision := 6;
  c_perf_step double precision := 1.0 * v_f;
  c_perf_var double precision := (6.0 * v_f) ^ 2;
  c_assess_var double precision := (5.0 * v_f) ^ 2;
  v_ids uuid[];
  v_n integer;
  v_mu double precision[];
  v_base numeric[];
  v_prior_var double precision[];
  v_p double precision[];
  v_event record;
  v_i integer;
  v_j integer;
  v_k integer;
  v_l integer;
  v_s double precision;
  v_y double precision;
  v_pred double precision;
  v_gain double precision;
  v_part integer[];
  v_team smallint[];
  v_perf double precision[];
  v_h double precision[];
  v_before double precision[];
  v_pht double precision[];
  v_touched integer[];
  v_n1 integer;
  v_n2 integer;
  v_mean1 double precision;
  v_mean2 double precision;
  v_nudge double precision[];
begin
  select array_agg(id order by id) into v_ids from players where roster_id = p_roster_id;
  v_n := coalesce(cardinality(v_ids), 0);
  if v_n = 0 then return; end if;

  -- Initial state: learning starts at the seed, the base at its first recorded value.
  select array_agg(p.elo_seed::double precision order by p.id),
         array_agg(coalesce((
           select e.base_before from player_rating_events e
           where e.roster_id = p_roster_id and e.player_id = p.id and e.base_before is not null
           order by e.rating_order limit 1), p.base_rating) order by p.id),
         array_agg((coalesce(p.prior_sd::double precision, 10.0 * v_f)) ^ 2 order by p.id)
    into v_mu, v_base, v_prior_var
  from players p where p.roster_id = p_roster_id;
  v_p := array_fill(0::double precision, array[v_n * v_n]);
  for v_i in 1..v_n loop v_p[(v_i - 1) * v_n + v_i] := v_prior_var[v_i]; end loop;

  for v_event in
    select m.rating_order, m.created_at, m.id, r.outcome, r.goal_difference,
      null::uuid as player_id, null::numeric as base_before, null::numeric as base_after, null::numeric as assessed_rating
    from matches m join match_results r on r.match_id = m.id
    where m.roster_id = p_roster_id and m.status = 'completed'
    union all
    select e.rating_order, null, null, null, null, e.player_id, e.base_before, e.base_after, e.assessed_rating
    from player_rating_events e where e.roster_id = p_roster_id
    order by rating_order nulls first, created_at, id
  loop
    if v_event.player_id is not null then
      v_i := array_position(v_ids, v_event.player_id);
      if v_i is null then continue; end if;
      if v_event.assessed_rating is not null then
        -- Scalar observation of one player; correlated players move with him.
        v_s := v_p[(v_i - 1) * v_n + v_i] + c_assess_var;
        v_y := v_event.assessed_rating::double precision - v_mu[v_i];
        v_pht := array_fill(0::double precision, array[v_n]);
        v_touched := '{}';
        for v_k in 1..v_n loop
          if v_p[(v_k - 1) * v_n + v_i] <> 0 then
            v_pht[v_k] := v_p[(v_k - 1) * v_n + v_i];
            v_touched := v_touched || v_k;
          end if;
        end loop;
        foreach v_k in array v_touched loop
          v_mu[v_k] := v_mu[v_k] + v_pht[v_k] * v_y / v_s;
          foreach v_l in array v_touched loop
            v_p[(v_k - 1) * v_n + v_l] := v_p[(v_k - 1) * v_n + v_l] - v_pht[v_k] * v_pht[v_l] / v_s;
          end loop;
        end loop;
      elsif v_event.base_after is null then
        -- Explicit reset: forget the learning and its correlations, keep the matches.
        v_mu[v_i] := v_base[v_i];
        for v_k in 1..v_n loop
          v_p[(v_i - 1) * v_n + v_k] := 0;
          v_p[(v_k - 1) * v_n + v_i] := 0;
        end loop;
        v_p[(v_i - 1) * v_n + v_i] := v_prior_var[v_i];
      else
        -- A base edit shifts the prior, so it shifts the learned mean by the same amount.
        v_base[v_i] := v_event.base_after;
        v_mu[v_i] := v_mu[v_i] + (v_event.base_after - v_event.base_before)::double precision;
      end if;
      continue;
    end if;

    select array_agg(array_position(v_ids, mp.player_id) order by mp.team, mp.ordinal),
           array_agg(mp.team order by mp.team, mp.ordinal),
           array_agg(mp.performance_rating::double precision order by mp.team, mp.ordinal)
      into v_part, v_team, v_perf
    from match_participants mp where mp.match_id = v_event.id;
    v_n1 := (select count(*) from unnest(v_team) t where t = 1);
    v_n2 := (select count(*) from unnest(v_team) t where t = 2);
    if v_n1 = 0 or v_n2 = 0 or array_position(v_part, null) is not null then
      raise exception 'El partido % no tiene equipos completos.', v_event.id;
    end if;

    v_before := '{}';
    v_h := '{}';
    v_pred := 0;
    for v_j in 1..cardinality(v_part) loop
      v_i := v_part[v_j];
      v_p[(v_i - 1) * v_n + v_i] := v_p[(v_i - 1) * v_n + v_i] + c_drift_var;
      v_before := v_before || v_mu[v_i];
      v_h := v_h || (case when v_team[v_j] = 1 then c_goals_per_point / v_n1 else -c_goals_per_point / v_n2 end);
      v_pred := v_pred + v_h[v_j] * v_mu[v_i];
    end loop;

    v_y := case v_event.outcome
      when 'team_one' then coalesce(nullif(v_event.goal_difference, 0)::double precision, c_unknown_margin)
      when 'team_two' then -coalesce(nullif(v_event.goal_difference, 0)::double precision, c_unknown_margin)
      else 0 end;
    v_y := greatest(-c_margin_clamp, least(c_margin_clamp, v_y));

    -- Team-margin update: K = P h / (h' P h + R).
    v_pht := array_fill(0::double precision, array[v_n]);
    v_touched := '{}';
    for v_k in 1..v_n loop
      v_s := 0;
      for v_j in 1..cardinality(v_part) loop
        v_s := v_s + v_p[(v_k - 1) * v_n + v_part[v_j]] * v_h[v_j];
      end loop;
      if v_s <> 0 then v_pht[v_k] := v_s; v_touched := v_touched || v_k; end if;
    end loop;
    v_s := c_margin_var;
    for v_j in 1..cardinality(v_part) loop v_s := v_s + v_h[v_j] * v_pht[v_part[v_j]]; end loop;
    foreach v_k in array v_touched loop
      v_mu[v_k] := v_mu[v_k] + v_pht[v_k] * (v_y - v_pred) / v_s;
      foreach v_l in array v_touched loop
        v_p[(v_k - 1) * v_n + v_l] := v_p[(v_k - 1) * v_n + v_l] - v_pht[v_k] * v_pht[v_l] / v_s;
      end loop;
    end loop;

    -- Performance votes: centred per team and re-centred after weighting, so every
    -- team's nudges sum to zero and votes cannot inflate the scale.
    v_mean1 := (select avg(v_perf[j]) from generate_subscripts(v_team, 1) j where v_team[j] = 1);
    v_mean2 := (select avg(v_perf[j]) from generate_subscripts(v_team, 1) j where v_team[j] = 2);
    v_nudge := '{}';
    for v_j in 1..cardinality(v_part) loop
      v_i := v_part[v_j];
      v_gain := v_p[(v_i - 1) * v_n + v_i] / (v_p[(v_i - 1) * v_n + v_i] + c_perf_var);
      v_nudge := v_nudge || (v_gain * c_perf_step * (v_perf[v_j] - case when v_team[v_j] = 1 then v_mean1 else v_mean2 end));
    end loop;
    v_mean1 := (select avg(v_nudge[j]) from generate_subscripts(v_team, 1) j where v_team[j] = 1);
    v_mean2 := (select avg(v_nudge[j]) from generate_subscripts(v_team, 1) j where v_team[j] = 2);
    for v_j in 1..cardinality(v_part) loop
      v_i := v_part[v_j];
      v_mu[v_i] := v_mu[v_i] + v_nudge[v_j] - case when v_team[v_j] = 1 then v_mean1 else v_mean2 end;
    end loop;

    update match_participants mp set
      rating_offset = round((v_mu[x.idx] - x.prior_mean)::numeric, 8),
      rating_after = round(v_mu[x.idx]::numeric, 4),
      rating_sd_after = round(sqrt(v_p[(x.idx - 1) * v_n + x.idx])::numeric, 4)
    from (select v_ids[u.idx] as player_id, u.idx, u.prior_mean
          from unnest(v_part, v_before) as u(idx, prior_mean)) x
    where mp.match_id = v_event.id and mp.player_id = x.player_id;
  end loop;

  update players p set
    base_rating = v_base[x.idx],
    learned_rating = round(v_mu[x.idx]::numeric, 8),
    rating_sd = round(sqrt(v_p[(x.idx - 1) * v_n + x.idx])::numeric, 4)
  from (select v_ids[i] as id, i as idx from generate_subscripts(v_ids, 1) i) x
  where p.id = x.id;
end;
$$;
revoke execute on function fulbo_parejo.replay_roster_ratings(uuid) from public, anon, authenticated;

-- Recording validates and stores the match, then replays the timeline.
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
    0,
    supplied_ratings.performance_rating, supplied_ratings.goals
  from participants join supplied_ratings using (player_id);
  insert into fulbo_parejo.match_results (match_id, outcome, goal_difference) values (v_match_id, p_outcome, p_goal_difference);
  perform fulbo_parejo.replay_roster_ratings(p_roster_id);
  return v_match_id;
end;
$$;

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

  perform replay_roster_ratings(v_roster_id);
end;
$$;

create or replace function fulbo_parejo.update_roster_player(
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
  update players set
    name = trim(p_name),
    preferred_position = p_preferred_position,
    secondary_position = case when p_set_secondary_position then p_secondary_position else players.secondary_position end,
    icon = p_icon,
    color = p_color
  where id = p_player_id;
  if v_new_base <> v_previous_base then
    insert into player_rating_events(rating_order, roster_id, player_id, base_before, base_after)
    values (nextval('fulbo_parejo.rating_timeline_order'), v_roster_id, p_player_id, v_previous_base, v_new_base);
    perform replay_roster_ratings(v_roster_id);
  end if;
  return query select * from players where id = p_player_id;
end;
$$;

create or replace function fulbo_parejo.reset_player_learning(p_player_id uuid)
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
  insert into player_rating_events(rating_order, roster_id, player_id)
  values (nextval('fulbo_parejo.rating_timeline_order'), v_roster_id, p_player_id);
  perform replay_roster_ratings(v_roster_id);
  return query select * from players where id = p_player_id;
end;
$$;

-- "Reajustar medias": the group's pairwise ordering, mapped onto the current
-- rating ladder by the client, enters the timeline as observations, not overwrites.
create function fulbo_parejo.apply_rating_assessment(p_roster_id uuid, p_ratings jsonb)
returns setof fulbo_parejo.players
language plpgsql security definer set search_path = fulbo_parejo as $$
declare
  v_count integer;
  v_distinct integer;
  v_valid integer;
  v_scale smallint;
  v_entry record;
begin
  perform lock_rating_timeline(p_roster_id);
  if auth.uid() is null or not can_write_roster(p_roster_id) then
    raise exception 'Plantel no encontrado o sin permiso.' using errcode = '42501';
  end if;
  if p_ratings is null or jsonb_typeof(p_ratings) <> 'array' then
    raise exception 'El reajuste debe ser una lista de jugadores.';
  end if;
  v_scale := roster_rating_scale(p_roster_id);
  with supplied as (
    select (item->>'player_id')::uuid as player_id, (item->>'rating')::numeric as rating
    from jsonb_array_elements(p_ratings) item
  ) select count(*), count(distinct player_id),
      count(*) filter (where rating between 0 and v_scale and exists (
        select 1 from players p where p.id = supplied.player_id and p.roster_id = p_roster_id and p.archived_at is null))
    into v_count, v_distinct, v_valid from supplied;
  if v_count < 2 or v_count <> v_distinct or v_count <> v_valid then
    raise exception 'El reajuste necesita al menos dos jugadores activos y únicos del plantel con medias válidas.';
  end if;
  for v_entry in
    select (item->>'player_id')::uuid as player_id, round((item->>'rating')::numeric, 4) as rating
    from jsonb_array_elements(p_ratings) with ordinality as input(item, position) order by position
  loop
    insert into player_rating_events(rating_order, roster_id, player_id, assessed_rating)
    values (nextval('fulbo_parejo.rating_timeline_order'), p_roster_id, v_entry.player_id, v_entry.rating);
  end loop;
  perform replay_roster_ratings(p_roster_id);
  return query select * from players where roster_id = p_roster_id order by name;
end;
$$;
revoke execute on function fulbo_parejo.apply_rating_assessment(uuid, jsonb) from public, anon;
grant execute on function fulbo_parejo.apply_rating_assessment(uuid, jsonb) to authenticated;

-- Recompute every roster's history with the new model.
do $backfill$
declare
  v_roster uuid;
begin
  for v_roster in select id from fulbo_parejo.rosters order by id loop
    perform fulbo_parejo.replay_roster_ratings(v_roster);
  end loop;
end;
$backfill$;
