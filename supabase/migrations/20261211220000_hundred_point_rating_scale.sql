-- One rating scale: 1-100. Rosters still on the legacy 10-point scale are converted
-- to 100 points and replayed; the server stops inferring a scale.
-- See docs/plans/2026-12-11-player-card-account-link-design.md (T1).
--
-- Why the conversion is exact: every rating-sized constant of the model is
-- multiplied by roster_rating_scale/100 (goals per point 0.15/f; drift, vote step,
-- vote noise, assessment noise, guest σ and default σ₀ all × f). Multiplying every
-- stored rating-sized value by 10 and setting f = 1 is a change of units, so the
-- replay reproduces the old posterior × 10 (up to the stored rounding).
--
-- Re-runnable: a converted roster is marked with rating_scale_upgraded_at and is
-- never converted again; the function patches are skipped once applied.
-- Rollback (manual): for marked rosters divide the same columns by 10, restore the
-- previous roster_rating_scale body and replay.

alter table fulbo_parejo.rosters add column if not exists rating_scale_upgraded_at timestamptz;
comment on column fulbo_parejo.rosters.rating_scale_upgraded_at is
  'When migration 20261211220000 converted this roster from the legacy 10-point scale to 100 points. NULL: it was never on the 10-point scale.';

-- 1. Convert legacy rosters. The criterion is the old roster_rating_scale body
-- (every base and seed at most 10), evaluated inline so a re-run never sees a
-- converted roster as legacy.
do $convert$
declare
  v_roster uuid;
begin
  for v_roster in
    select r.id from fulbo_parejo.rosters r
    where r.rating_scale_upgraded_at is null
      and exists (select 1 from fulbo_parejo.players p where p.roster_id = r.id)
      and not exists (select 1 from fulbo_parejo.players p where p.roster_id = r.id and greatest(p.base_rating, p.elo_seed) > 10)
    order by r.id
  loop
    perform fulbo_parejo.lock_rating_timeline(v_roster);
    update fulbo_parejo.players set
      base_rating = base_rating * 10,
      learned_rating = learned_rating * 10,
      elo_seed = elo_seed * 10,
      -- least() ignores NULL, so keep a NULL (default) prior explicitly NULL.
      prior_sd = case when prior_sd is null then null else least(prior_sd * 10, 100) end,
      rating_sd = rating_sd * 10
    where roster_id = v_roster;
    update fulbo_parejo.match_participants mp set
      rating_offset = mp.rating_offset * 10,
      rating_after = mp.rating_after * 10,
      rating_sd_after = mp.rating_sd_after * 10
    from fulbo_parejo.matches m
    where m.id = mp.match_id and m.roster_id = v_roster;
    update fulbo_parejo.player_rating_events set
      base_before = base_before * 10,
      base_after = base_after * 10,
      assessed_rating = assessed_rating * 10
    where roster_id = v_roster;
    -- The cached posterior is in the old units; the replay below rebuilds it.
    delete from fulbo_parejo.roster_rating_state where roster_id = v_roster;
    update fulbo_parejo.rosters set rating_scale_upgraded_at = now() where id = v_roster;
  end loop;
end;
$convert$;

-- 2. Every match is a 100-point match; nothing may store another scale.
update fulbo_parejo.matches set rating_scale = 100 where rating_scale <> 100;
alter table fulbo_parejo.matches alter column rating_scale set default 100;
alter table fulbo_parejo.matches drop constraint if exists matches_rating_scale_check;
alter table fulbo_parejo.matches drop constraint if exists matches_rating_scale_hundred_check;
alter table fulbo_parejo.matches add constraint matches_rating_scale_hundred_check check (rating_scale = 100);
comment on column fulbo_parejo.matches.rating_scale is
  'Always 100 since 20261211220000. Kept for clients and metrics that still read it.';

-- 3. The model has one scale. The function stays (same name and signature) so the
-- replay code and its digest keep their shape; f = 1 makes every constant the
-- 100-point one. Its source changes, so every old snapshot is invalidated.
create or replace function fulbo_parejo.roster_rating_scale(p_roster_id uuid)
returns smallint language sql stable set search_path = fulbo_parejo as $$
  select 100::smallint;
$$;
revoke execute on function fulbo_parejo.roster_rating_scale(uuid) from public, anon, authenticated;

-- 4. record_match and record_match_with_guests inferred a scale per match from the
-- players' values. Patch exactly that statement in their current bodies, failing
-- closed if the body is not the expected one.
do $patch$
declare
  v_item record;
  v_def text;
begin
  for v_item in
    select * from (values
      ('fulbo_parejo.record_match(uuid, jsonb, jsonb, uuid, text, integer, jsonb)'::regprocedure,
       'select case when exists (select 1 from fulbo_parejo.players where id = any(v_player_ids) and greatest(base_rating, learned_rating, elo_seed) > 10) then 100 else 10 end into v_rating_scale;'),
      ('fulbo_parejo.record_match_with_guests(uuid, jsonb, jsonb, uuid, text, integer, jsonb, jsonb)'::regprocedure,
       'select case when exists (select 1 from players where id = any(v_player_ids) and greatest(base_rating, learned_rating, elo_seed) > 10) then 100 else 10 end into v_rating_scale;')
    ) t(fn, old_statement)
  loop
    v_def := pg_get_functiondef(v_item.fn);
    if position(v_item.old_statement in v_def) > 0 then
      if (length(v_def) - length(replace(v_def, v_item.old_statement, ''))) <> length(v_item.old_statement) then
        raise exception 'Unexpected body for %: the scale statement is not unique', v_item.fn;
      end if;
      execute replace(v_def, v_item.old_statement, 'v_rating_scale := 100;');
    elsif position('v_rating_scale := 100;' in v_def) = 0 then
      raise exception 'Unexpected body for %: no scale statement to patch', v_item.fn;
    end if;
  end loop;
end;
$patch$;

-- 5. Rebuild every snapshot with the 100-point model. Converted rosters get their
-- posterior in the new units; the rest replay to the values they already store.
do $replay$
declare
  v_roster uuid;
begin
  for v_roster in select id from fulbo_parejo.rosters order by id loop
    perform fulbo_parejo.lock_rating_timeline(v_roster);
    perform fulbo_parejo.replay_roster_ratings_full(v_roster);
  end loop;
end;
$replay$;

-- 6. Rollout guard. A browser tab opened before this migration may still hold a
-- converted roster in 10-point units and send a new or edited base rating of 1-10.
-- For 14 days after a roster was converted, a base rating of 10 or less written to
-- it (a new player, or a changed base) is refused with a reload hint instead of
-- being stored as a 1-100 value. Rosters that were never on the 10-point scale
-- (and every roster after the window) are not affected; the old client already
-- used 100 points for empty rosters. A rewrite of an unchanged base passes.
create or replace function fulbo_parejo.guard_converted_roster_base_rating()
returns trigger
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
begin
  if new.base_rating is not null and new.base_rating <= 10
     and (tg_op = 'INSERT' or new.base_rating is distinct from old.base_rating)
     and exists (select 1 from rosters r where r.id = new.roster_id
                 and r.rating_scale_upgraded_at > now() - interval '14 days') then
    raise exception 'Las medias ahora van de 1 a 100. Recargá la página y cargá la media de nuevo.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function fulbo_parejo.guard_converted_roster_base_rating() from public, anon, authenticated;
drop trigger if exists guard_converted_roster_base_rating on fulbo_parejo.players;
create trigger guard_converted_roster_base_rating
  before insert or update of base_rating on fulbo_parejo.players
  for each row execute function fulbo_parejo.guard_converted_roster_base_rating();
