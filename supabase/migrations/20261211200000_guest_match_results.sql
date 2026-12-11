-- Official results for mixed matches: roster players plus temporary guests.
-- Guests are stored per match (name, team, goals). They never become players and never
-- get rating rows. The replay marginalises each guest as an unknown player (see docs/plans/2026-12-11-guest-match-results-design.md).
-- Roster-only matches are untouched: record_match is unchanged and the replay adds guest terms only when a match has guests.

create table fulbo_parejo.match_guests (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references fulbo_parejo.matches(id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  team smallint check (team in (1, 2)),
  ordinal integer not null check (ordinal >= 0),
  goals integer check (goals >= 0),
  created_at timestamptz not null default now()
);
-- team null = the guest sat out (unassigned).
create unique index match_guests_slot on fulbo_parejo.match_guests (match_id, coalesce(team, 0), ordinal);
alter table fulbo_parejo.match_guests enable row level security;
-- Same role model as the match tables: only managers read them; writes go through the RPC.
create policy "Managers view guests" on fulbo_parejo.match_guests for select to authenticated
using (exists (select 1 from fulbo_parejo.matches m where m.id = match_id and fulbo_parejo.can_write_roster(m.roster_id)));
revoke all on fulbo_parejo.match_guests from public, anon, authenticated;
grant select on fulbo_parejo.match_guests to authenticated;

-- Seam: same body as 20261211100000_bayesian_ratings.sql plus the guest terms
-- (match_guests team counts, guest mean in the prediction, guest variance in the innovation).
create or replace function fulbo_parejo.replay_roster_ratings(p_roster_id uuid)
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
  -- A guest is an unknown player seen once: default new-player prior, never stored.
  c_guest_var double precision := (10.0 * v_f) ^ 2;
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
  v_g1 integer;
  v_g2 integer;
  v_guest_mean double precision;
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
    -- Guests count in their team's size, so each roster player keeps a 1/n share.
    select count(*) filter (where g.team = 1), count(*) filter (where g.team = 2)
      into v_g1, v_g2 from match_guests g where g.match_id = v_event.id;
    v_n1 := v_n1 + v_g1;
    v_n2 := v_n2 + v_g2;
    if v_n1 = 0 or v_n2 = 0 or v_part is null or array_position(v_part, null) is not null then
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
    -- Guests are marginalised: expected strength = pre-match mean of the roster participants.
    if v_g1 + v_g2 > 0 then
      v_guest_mean := (select avg(x) from unnest(v_before) x);
      v_pred := v_pred + v_guest_mean * c_goals_per_point * (v_g1::double precision / v_n1 - v_g2::double precision / v_n2);
    end if;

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
    if v_g1 + v_g2 > 0 then
      v_s := v_s + c_guest_var * c_goals_per_point ^ 2 * (v_g1::double precision / v_n1 ^ 2 + v_g2::double precision / v_n2 ^ 2);
    end if;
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

create function fulbo_parejo.record_match_with_guests(
  p_roster_id uuid,
  p_team_one jsonb,
  p_team_two jsonb,
  p_unassigned_player_id uuid,
  p_outcome text,
  p_goal_difference integer,
  p_performance_ratings jsonb,
  p_guests jsonb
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
  v_guests jsonb := coalesce(p_guests, '[]'::jsonb);
  v_guests_valid boolean;
  v_g1 integer;
  v_g2 integer;
  v_g_out integer;
  v_rating_scale smallint;
  v_valid_player_count integer;
  v_rating_count integer;
  v_distinct_rating_count integer;
  v_matched_rating_count integer;
  v_ratings_valid boolean;
  v_player record;
begin
  perform lock_rating_timeline(p_roster_id);
  if auth.uid() is null or not can_write_roster(p_roster_id) then
    raise exception 'Plantel no encontrado o sin permiso.';
  end if;
  if jsonb_typeof(p_team_one) <> 'array' or jsonb_typeof(p_team_two) <> 'array' then
    raise exception 'Los equipos deben ser listas de jugadores.';
  end if;
  if p_outcome not in ('team_one', 'team_two', 'draw') then raise exception 'Resultado inválido.'; end if;
  if p_goal_difference is not null and p_goal_difference < 0 then raise exception 'La diferencia de goles no puede ser negativa.'; end if;
  if p_performance_ratings is null or jsonb_typeof(p_performance_ratings) <> 'array' then raise exception 'Las valoraciones de rendimiento son obligatorias.'; end if;
  if jsonb_typeof(v_guests) <> 'array' then raise exception 'Los invitados necesitan una lista.'; end if;

  -- Every element must pass; a missing key yields false (never NULL), and the CASEs only cast
  -- values whose text form is already a plain integer, so bad input never reaches a raw cast error.
  select coalesce(bool_and(coalesce(
           case when jsonb_typeof(g) = 'object' and jsonb_typeof(g -> 'name') = 'string'
             then char_length(btrim(g ->> 'name')) between 1 and 60 else false end
           and case coalesce(jsonb_typeof(g -> 'team'), 'null')
             when 'null' then true when 'number' then (g ->> 'team') in ('1', '2') else false end
           and case coalesce(jsonb_typeof(g -> 'goals'), 'null')
             when 'null' then true
             when 'number' then case when (g ->> 'goals') ~ '^[0-9]{1,10}$' then (g ->> 'goals')::bigint <= 2147483647 else false end
             else false end,
         false)), true)
    into v_guests_valid from jsonb_array_elements(v_guests) g;
  if not v_guests_valid then
    raise exception 'Los invitados necesitan un nombre de 1 a 60 caracteres, equipo 1, 2 o sin asignar y goles no negativos.';
  end if;
  select count(*) filter (where (g ->> 'team')::smallint = 1),
         count(*) filter (where (g ->> 'team')::smallint = 2),
         count(*) filter (where g ->> 'team' is null)
    into v_g1, v_g2, v_g_out from jsonb_array_elements(v_guests) g;

  select array_agg(value::uuid order by ordinality) into v_team_one_ids from jsonb_array_elements_text(p_team_one) with ordinality as team(value, ordinality);
  select array_agg(value::uuid order by ordinality) into v_team_two_ids from jsonb_array_elements_text(p_team_two) with ordinality as team(value, ordinality);
  v_team_one_ids := coalesce(v_team_one_ids, '{}');
  v_team_two_ids := coalesce(v_team_two_ids, '{}');
  if cardinality(v_team_one_ids) + v_g1 < 1 or cardinality(v_team_one_ids) + v_g1 <> cardinality(v_team_two_ids) + v_g2 then
    raise exception 'Los equipos deben tener la misma cantidad de jugadores.';
  end if;
  v_player_ids := v_team_one_ids || v_team_two_ids;
  if cardinality(v_player_ids) = 0 then raise exception 'El partido necesita al menos un jugador del plantel.'; end if;
  if (select count(distinct player_id) from unnest(v_player_ids) as player_id) <> cardinality(v_player_ids) then raise exception 'Un jugador no puede estar en ambos equipos.'; end if;
  if (p_unassigned_player_id is not null)::integer + v_g_out > 1 then raise exception 'Solo una persona puede quedar sin asignar.'; end if;

  select count(*) into v_valid_player_count from players where roster_id = p_roster_id and archived_at is null and id = any(v_player_ids);
  if v_valid_player_count <> cardinality(v_player_ids) then raise exception 'Todos los jugadores deben ser activos y pertenecer al plantel.'; end if;
  if p_unassigned_player_id is not null and (p_unassigned_player_id = any(v_player_ids) or not exists (
    select 1 from players where id = p_unassigned_player_id and roster_id = p_roster_id and archived_at is null
  )) then raise exception 'El jugador no asignado debe ser activo, pertenecer al plantel y no jugar el partido.'; end if;

  -- Performance votes are for roster players only; guests are never rated.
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

  for v_player in select id from players where id = any(v_player_ids) order by id for update loop null; end loop;
  select case when exists (select 1 from players where id = any(v_player_ids) and greatest(base_rating, learned_rating, elo_seed) > 10) then 100 else 10 end into v_rating_scale;

  insert into matches (roster_id, team_size, unassigned_player_id, rating_scale, status, rating_order)
  values (p_roster_id, cardinality(v_team_one_ids) + v_g1, p_unassigned_player_id, v_rating_scale, 'completed', nextval('fulbo_parejo.rating_timeline_order')) returning id into v_match_id;
  with participants as (
    select player_id, 1::smallint as team, ordinal - 1 as ordinal from unnest(v_team_one_ids) with ordinality as player(player_id, ordinal)
    union all select player_id, 2::smallint as team, ordinal - 1 as ordinal from unnest(v_team_two_ids) with ordinality as player(player_id, ordinal)
  ), supplied_ratings as (
    select player_id, performance_rating, goals from jsonb_to_recordset(p_performance_ratings) as rating(player_id uuid, performance_rating smallint, goals integer)
  )
  insert into match_participants (match_id, player_id, team, ordinal, rating_offset, performance_rating, goals)
  select v_match_id, participants.player_id, participants.team, participants.ordinal, 0, supplied_ratings.performance_rating, supplied_ratings.goals
  from participants join supplied_ratings using (player_id);
  -- Guest ordinals follow their order within each team (or among the unassigned).
  insert into match_guests (match_id, name, team, ordinal, goals)
  select v_match_id, btrim(g ->> 'name'), (g ->> 'team')::smallint,
    row_number() over (partition by g ->> 'team' order by position) - 1, (g ->> 'goals')::integer
  from jsonb_array_elements(v_guests) with ordinality as guest(g, position);
  insert into match_results (match_id, outcome, goal_difference) values (v_match_id, p_outcome, p_goal_difference);
  perform replay_roster_ratings(p_roster_id);
  return v_match_id;
end;
$$;
revoke execute on function fulbo_parejo.record_match_with_guests(uuid, jsonb, jsonb, uuid, text, integer, jsonb, jsonb) from public, anon;
grant execute on function fulbo_parejo.record_match_with_guests(uuid, jsonb, jsonb, uuid, text, integer, jsonb, jsonb) to authenticated;
