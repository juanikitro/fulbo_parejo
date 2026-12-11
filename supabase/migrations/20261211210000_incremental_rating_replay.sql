-- Incremental rating replay. The Kalman filter is causal: appending a match at
-- the end of the timeline cannot change any earlier posterior. So when the only
-- new timeline items since the last replay are completed matches ordered after
-- it, the replay resumes from the persisted posterior (mean vector and full
-- covariance) instead of starting again from the priors. Anything else (edits,
-- deletes, back-dated items, base edits, resets, assessments, new or removed
-- players, prior changes, model code changes) falls back to the full replay.
-- Both paths run the same timeline loop, so they agree to the last bit.
-- See docs/bayesian-ratings.md, "Incremental replay".

-- Private per-roster posterior snapshot written by every replay.
create table fulbo_parejo.roster_rating_state (
  roster_id uuid primary key references fulbo_parejo.rosters(id) on delete cascade,
  model_digest text not null,
  player_ids uuid[] not null,
  mu double precision[] not null,
  cov double precision[] not null,
  last_order bigint,
  inputs_digest numeric not null,
  last_mode text not null check (last_mode in ('full', 'incremental')),
  incremental_count bigint not null default 0,
  updated_at timestamptz not null default now()
);
comment on table fulbo_parejo.roster_rating_state is
  'Posterior (mean, full covariance) after the last rating replay, plus a digest of every replay input. Internal cache: deleting a row only forces the next replay to be full.';
alter table fulbo_parejo.roster_rating_state enable row level security;
revoke all on fulbo_parejo.roster_rating_state from public, anon, authenticated;

-- Identity of the model code. A snapshot written by different step or replay
-- code (for example new constants) is never resumed.
create function fulbo_parejo.rating_model_digest()
returns text language sql stable set search_path = pg_catalog as $$
  select md5(string_agg(p.proname || ':' || p.prosrc, '|' order by p.proname))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'fulbo_parejo'
    and p.proname in ('rating_replay_timeline', 'replay_roster_ratings_full', 'roster_rating_scale');
$$;
revoke execute on function fulbo_parejo.rating_model_digest() from public, anon, authenticated;

-- Order-independent digest of every row the replay reads, split into the
-- prefix (items ordered at or before p_upto, unordered items, and players)
-- and the total. Each row hashes to 64 bits; the digest is their sum. Values are
-- normalised (trim_scale, epoch) so equal numbers and instants hash equally.
create function fulbo_parejo.rating_inputs_digest(p_roster_id uuid, p_upto bigint, out prefix numeric, out total numeric)
language sql stable set search_path = fulbo_parejo as $$
  with timeline_rows(ord, txt) as (
    select null::bigint, concat_ws('|', 'p', p.id, trim_scale(p.elo_seed), trim_scale(p.prior_sd), trim_scale(p.base_rating))
    from players p where p.roster_id = p_roster_id
    union all
    select m.rating_order, concat_ws('|', 'm', m.id, m.rating_order, extract(epoch from m.created_at), r.outcome, r.goal_difference)
    from matches m join match_results r on r.match_id = m.id
    where m.roster_id = p_roster_id and m.status = 'completed'
    union all
    select m.rating_order, concat_ws('|', 'q', m.id, mp.player_id, mp.team, mp.ordinal, mp.performance_rating)
    from matches m join match_results r on r.match_id = m.id
    join match_participants mp on mp.match_id = m.id
    where m.roster_id = p_roster_id and m.status = 'completed'
    union all
    select m.rating_order, concat_ws('|', 'g', m.id, g.team, g.ordinal)
    from matches m join match_results r on r.match_id = m.id
    join match_guests g on g.match_id = m.id
    where m.roster_id = p_roster_id and m.status = 'completed'
    union all
    select e.rating_order, concat_ws('|', 'e', e.rating_order, e.player_id, trim_scale(e.base_before), trim_scale(e.base_after), trim_scale(e.assessed_rating))
    from player_rating_events e where e.roster_id = p_roster_id
  ), hashed as (
    select ord, hashtextextended(txt, 0)::numeric as h from timeline_rows
  )
  select coalesce(sum(h) filter (where ord is null or (p_upto is not null and ord <= p_upto)), 0),
         coalesce(sum(h), 0)
  from hashed;
$$;
revoke execute on function fulbo_parejo.rating_inputs_digest(uuid, bigint) from public, anon, authenticated;


-- The model, applied to every timeline item in order (formerly the loop of
-- replay_roster_ratings, including the guest terms of 20261211200000_guest_match_results). A full replay starts from the priors with
-- p_resume = false; an incremental replay starts from the snapshot with
-- p_resume = true and only visits completed matches ordered after p_after.
-- Model (100-point scale; every rating-sized constant is multiplied by scale/100):
--   theta_i ~ N(elo_seed_i, prior_sd_i^2)                       prior = initial rating
--   theta_i(t+1) = theta_i(t) + N(0, 1.0^2) per match played    form drift
--   margin = 0.15 * (mean(theta_A) - mean(theta_B)) + N(0, 2.5^2) goals
--   performance votes, centred within each team, nudge credit without inflating the scale
--   an assessment is a direct observation theta_i = target + N(0, 5^2)
create function fulbo_parejo.rating_replay_timeline(
  p_roster_id uuid,
  p_ids uuid[],
  p_prior_var double precision[],
  p_resume boolean,
  p_after bigint,
  inout p_mu double precision[],
  inout p_cov double precision[],
  inout p_base numeric[],
  out p_last_order bigint
)
language plpgsql set search_path = fulbo_parejo as $$
declare
  v_f double precision := roster_rating_scale(p_roster_id) / 100.0;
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
  v_n integer := cardinality(p_ids);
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
  p_last_order := p_after;
  for v_event in
    select * from (
      select m.rating_order, m.created_at, m.id, r.outcome, r.goal_difference,
        null::uuid as player_id, null::numeric as base_before, null::numeric as base_after, null::numeric as assessed_rating
      from matches m join match_results r on r.match_id = m.id
      where m.roster_id = p_roster_id and m.status = 'completed'
      union all
      select e.rating_order, null, null, null, null, e.player_id, e.base_before, e.base_after, e.assessed_rating
      from player_rating_events e where e.roster_id = p_roster_id
    ) timeline
    where not p_resume or timeline.rating_order > coalesce(p_after, -9223372036854775808)
    order by rating_order nulls first, created_at, id
  loop
    p_last_order := greatest(p_last_order, v_event.rating_order);
    if v_event.player_id is not null then
      if p_resume then
        raise exception 'Internal error: rating event % reached an incremental replay.', v_event.rating_order;
      end if;
      v_i := array_position(p_ids, v_event.player_id);
      if v_i is null then continue; end if;
      if v_event.assessed_rating is not null then
        -- Scalar observation of one player; correlated players move with him.
        v_s := p_cov[(v_i - 1) * v_n + v_i] + c_assess_var;
        v_y := v_event.assessed_rating::double precision - p_mu[v_i];
        v_pht := array_fill(0::double precision, array[v_n]);
        v_touched := '{}';
        for v_k in 1..v_n loop
          if p_cov[(v_k - 1) * v_n + v_i] <> 0 then
            v_pht[v_k] := p_cov[(v_k - 1) * v_n + v_i];
            v_touched := v_touched || v_k;
          end if;
        end loop;
        foreach v_k in array v_touched loop
          p_mu[v_k] := p_mu[v_k] + v_pht[v_k] * v_y / v_s;
          foreach v_l in array v_touched loop
            p_cov[(v_k - 1) * v_n + v_l] := p_cov[(v_k - 1) * v_n + v_l] - v_pht[v_k] * v_pht[v_l] / v_s;
          end loop;
        end loop;
      elsif v_event.base_after is null then
        -- Explicit reset: forget the learning and its correlations, keep the matches.
        p_mu[v_i] := p_base[v_i];
        for v_k in 1..v_n loop
          p_cov[(v_i - 1) * v_n + v_k] := 0;
          p_cov[(v_k - 1) * v_n + v_i] := 0;
        end loop;
        p_cov[(v_i - 1) * v_n + v_i] := p_prior_var[v_i];
      else
        -- A base edit shifts the prior, so it shifts the learned mean by the same amount.
        p_base[v_i] := v_event.base_after;
        p_mu[v_i] := p_mu[v_i] + (v_event.base_after - v_event.base_before)::double precision;
      end if;
      continue;
    end if;

    select array_agg(array_position(p_ids, mp.player_id) order by mp.team, mp.ordinal),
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
      p_cov[(v_i - 1) * v_n + v_i] := p_cov[(v_i - 1) * v_n + v_i] + c_drift_var;
      v_before := v_before || p_mu[v_i];
      v_h := v_h || (case when v_team[v_j] = 1 then c_goals_per_point / v_n1 else -c_goals_per_point / v_n2 end);
      v_pred := v_pred + v_h[v_j] * p_mu[v_i];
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
        v_s := v_s + p_cov[(v_k - 1) * v_n + v_part[v_j]] * v_h[v_j];
      end loop;
      if v_s <> 0 then v_pht[v_k] := v_s; v_touched := v_touched || v_k; end if;
    end loop;
    v_s := c_margin_var;
    if v_g1 + v_g2 > 0 then
      v_s := v_s + c_guest_var * c_goals_per_point ^ 2 * (v_g1::double precision / v_n1 ^ 2 + v_g2::double precision / v_n2 ^ 2);
    end if;
    for v_j in 1..cardinality(v_part) loop v_s := v_s + v_h[v_j] * v_pht[v_part[v_j]]; end loop;
    foreach v_k in array v_touched loop
      p_mu[v_k] := p_mu[v_k] + v_pht[v_k] * (v_y - v_pred) / v_s;
      foreach v_l in array v_touched loop
        p_cov[(v_k - 1) * v_n + v_l] := p_cov[(v_k - 1) * v_n + v_l] - v_pht[v_k] * v_pht[v_l] / v_s;
      end loop;
    end loop;

    -- Performance votes: centred per team and re-centred after weighting, so every
    -- team's nudges sum to zero and votes cannot inflate the scale.
    v_mean1 := (select avg(v_perf[j]) from generate_subscripts(v_team, 1) j where v_team[j] = 1);
    v_mean2 := (select avg(v_perf[j]) from generate_subscripts(v_team, 1) j where v_team[j] = 2);
    v_nudge := '{}';
    for v_j in 1..cardinality(v_part) loop
      v_i := v_part[v_j];
      v_gain := p_cov[(v_i - 1) * v_n + v_i] / (p_cov[(v_i - 1) * v_n + v_i] + c_perf_var);
      v_nudge := v_nudge || (v_gain * c_perf_step * (v_perf[v_j] - case when v_team[v_j] = 1 then v_mean1 else v_mean2 end));
    end loop;
    v_mean1 := (select avg(v_nudge[j]) from generate_subscripts(v_team, 1) j where v_team[j] = 1);
    v_mean2 := (select avg(v_nudge[j]) from generate_subscripts(v_team, 1) j where v_team[j] = 2);
    for v_j in 1..cardinality(v_part) loop
      v_i := v_part[v_j];
      p_mu[v_i] := p_mu[v_i] + v_nudge[v_j] - case when v_team[v_j] = 1 then v_mean1 else v_mean2 end;
    end loop;

    update match_participants mp set
      rating_offset = round((p_mu[x.idx] - x.prior_mean)::numeric, 8),
      rating_after = round(p_mu[x.idx]::numeric, 4),
      rating_sd_after = round(sqrt(p_cov[(x.idx - 1) * v_n + x.idx])::numeric, 4)
    from (select p_ids[u.idx] as player_id, u.idx, u.prior_mean
          from unnest(v_part, v_before) as u(idx, prior_mean)) x
    where mp.match_id = v_event.id and mp.player_id = x.player_id;
  end loop;
end;
$$;
revoke execute on function fulbo_parejo.rating_replay_timeline(uuid, uuid[], double precision[], boolean, bigint, double precision[], double precision[], numeric[])
  from public, anon, authenticated;

-- Writes the posterior to players and the snapshot. Both callers pass the input
-- digest they read before replaying; without one it is taken after the player write.
create function fulbo_parejo.rating_store_posterior(
  p_roster_id uuid,
  p_ids uuid[],
  p_mu double precision[],
  p_cov double precision[],
  p_base numeric[],
  p_last_order bigint,
  p_mode text,
  p_inputs_digest numeric
)
returns void language plpgsql set search_path = fulbo_parejo as $$
declare
  v_n integer := cardinality(p_ids);
begin
  update players p set
    base_rating = coalesce(p_base[x.idx], p.base_rating),
    learned_rating = round(p_mu[x.idx]::numeric, 8),
    rating_sd = round(sqrt(p_cov[(x.idx - 1) * v_n + x.idx])::numeric, 4)
  from (select p_ids[i] as id, i as idx from generate_subscripts(p_ids, 1) i) x
  where p.id = x.id;

  insert into roster_rating_state as s
    (roster_id, model_digest, player_ids, mu, cov, last_order, inputs_digest, last_mode, incremental_count, updated_at)
  values (p_roster_id, rating_model_digest(), p_ids, p_mu, p_cov, p_last_order,
    coalesce(p_inputs_digest, (rating_inputs_digest(p_roster_id, p_last_order)).total), p_mode,
    case when p_mode = 'incremental' then 1 else 0 end, now())
  on conflict (roster_id) do update set
    model_digest = excluded.model_digest,
    player_ids = excluded.player_ids,
    mu = excluded.mu,
    cov = excluded.cov,
    last_order = excluded.last_order,
    inputs_digest = excluded.inputs_digest,
    last_mode = excluded.last_mode,
    incremental_count = s.incremental_count + excluded.incremental_count,
    updated_at = excluded.updated_at;
end;
$$;
revoke execute on function fulbo_parejo.rating_store_posterior(uuid, uuid[], double precision[], double precision[], numeric[], bigint, text, numeric)
  from public, anon, authenticated;

-- Full replay from the priors.
create function fulbo_parejo.replay_roster_ratings_full(p_roster_id uuid)
returns void
language plpgsql set search_path = fulbo_parejo as $$
declare
  v_f double precision := roster_rating_scale(p_roster_id) / 100.0;
  v_ids uuid[];
  v_n integer;
  v_mu double precision[];
  v_base numeric[];
  v_prior_var double precision[];
  v_cov double precision[];
  v_last_order bigint;
  v_digest numeric;
  v_i integer;
begin
  select array_agg(id order by id) into v_ids from players where roster_id = p_roster_id;
  v_n := coalesce(cardinality(v_ids), 0);
  if v_n = 0 then
    delete from roster_rating_state where roster_id = p_roster_id;
    return;
  end if;

  -- Initial state: learning starts at the seed, the base at its first recorded value.
  select array_agg(p.elo_seed::double precision order by p.id),
         array_agg(coalesce((
           select e.base_before from player_rating_events e
           where e.roster_id = p_roster_id and e.player_id = p.id and e.base_before is not null
           order by e.rating_order limit 1), p.base_rating) order by p.id),
         array_agg((coalesce(p.prior_sd::double precision, 10.0 * v_f)) ^ 2 order by p.id)
    into v_mu, v_base, v_prior_var
  from players p where p.roster_id = p_roster_id;
  v_cov := array_fill(0::double precision, array[v_n * v_n]);
  for v_i in 1..v_n loop v_cov[(v_i - 1) * v_n + v_i] := v_prior_var[v_i]; end loop;
  -- Digest the inputs before reading the timeline, so a write that slips in during
  -- the loop can never be recorded as already replayed. If the replay then rewrites a
  -- drifted base_rating, the digest no longer matches and the next replay is full.
  v_digest := (rating_inputs_digest(p_roster_id, null)).total;

  select t.p_mu, t.p_cov, t.p_base, t.p_last_order into v_mu, v_cov, v_base, v_last_order
  from rating_replay_timeline(p_roster_id, v_ids, v_prior_var, false, null, v_mu, v_cov, v_base) t;

  perform rating_store_posterior(p_roster_id, v_ids, v_mu, v_cov, v_base, v_last_order, 'full', v_digest);
end;
$$;
revoke execute on function fulbo_parejo.replay_roster_ratings_full(uuid) from public, anon, authenticated;

-- Resume from the snapshot when only completed matches were appended after it.
-- Returns false, having written nothing, whenever that cannot be proven.
create function fulbo_parejo.replay_roster_ratings_incremental(p_roster_id uuid)
returns boolean
language plpgsql set search_path = fulbo_parejo as $$
declare
  v_state roster_rating_state%rowtype;
  v_ids uuid[];
  v_digest record;
  v_mu double precision[];
  v_cov double precision[];
  v_last_order bigint;
begin
  select * into v_state from roster_rating_state where roster_id = p_roster_id for update;
  if not found or v_state.model_digest is distinct from rating_model_digest() then return false; end if;
  select array_agg(id order by id) into v_ids from players where roster_id = p_roster_id;
  if v_ids is distinct from v_state.player_ids then return false; end if;
  -- Nothing at or before the snapshot changed (players, priors, bases, matches,
  -- results, participants, events), and nothing was inserted back-dated.
  select * into v_digest from rating_inputs_digest(p_roster_id, v_state.last_order);
  if v_digest.prefix <> v_state.inputs_digest then return false; end if;
  -- Only completed matches may follow the snapshot.
  if exists (select 1 from player_rating_events e
             where e.roster_id = p_roster_id and e.rating_order > coalesce(v_state.last_order, -9223372036854775808)) then
    return false;
  end if;

  select t.p_mu, t.p_cov, t.p_last_order into v_mu, v_cov, v_last_order
  from rating_replay_timeline(p_roster_id, v_ids, null, true, v_state.last_order, v_state.mu, v_state.cov, null) t;

  -- Incremental writes touch no digest input, so the total read above is current.
  perform rating_store_posterior(p_roster_id, v_ids, v_mu, v_cov, null, v_last_order, 'incremental', v_digest.total);
  return true;
end;
$$;
revoke execute on function fulbo_parejo.replay_roster_ratings_incremental(uuid) from public, anon, authenticated;

-- Entry point used by every write path. Same signature and contract as before.
create or replace function fulbo_parejo.replay_roster_ratings(p_roster_id uuid)
returns void
language plpgsql security definer set search_path = fulbo_parejo as $$
begin
  -- Callers already hold this transaction lock; taking it again is a no-op that
  -- keeps the snapshot read-modify-write serialized per roster for any caller.
  perform lock_rating_timeline(p_roster_id);
  if not replay_roster_ratings_incremental(p_roster_id) then
    perform replay_roster_ratings_full(p_roster_id);
  end if;
end;
$$;
revoke execute on function fulbo_parejo.replay_roster_ratings(uuid) from public, anon, authenticated;

-- Seed a snapshot for every roster. The full replay recomputes the values the
-- previous replay stored, so no rating changes.
do $seed$
declare
  v_roster uuid;
begin
  for v_roster in select id from fulbo_parejo.rosters order by id loop
    perform fulbo_parejo.replay_roster_ratings_full(v_roster);
  end loop;
end;
$seed$;
