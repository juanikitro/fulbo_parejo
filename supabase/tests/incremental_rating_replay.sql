-- Apply the production migration chain to an isolated database before running this file.
-- Property test: on randomized timelines, every replay that resumed from the
-- persisted posterior equals a full replay from the priors, and every change
-- that is not a pure append falls back to the full replay.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values ('12000000-0000-0000-0000-000000000001');
insert into fulbo_parejo.rosters(id, owner_id) values
  ('22000000-0000-0000-0000-000000000001', '12000000-0000-0000-0000-000000000001'),
  ('22000000-0000-0000-0000-000000000002', '12000000-0000-0000-0000-000000000001');
-- Roster 1 on the 100 scale with mixed priors; roster 2 on the legacy 10 scale.
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, prior_sd, icon, color)
select gen_random_uuid(), '22000000-0000-0000-0000-000000000001', 'A' || n, 30 + n * 3, 30 + n * 3, 30 + n * 3,
  case when n % 3 = 0 then null else 3 + n end, 'P', '#000000'
from generate_series(1, 12) n;
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
select gen_random_uuid(), '22000000-0000-0000-0000-000000000002', 'B' || n, 4 + n * 0.5, 4 + n * 0.5, 4 + n * 0.5, 'P', '#000000'
from generate_series(1, 8) n;

-- Outputs the replay writes, for comparison.
create function pg_temp.outputs(p_roster uuid) returns table(k text, v numeric) language sql as $$
  select 'p:' || id || ':' || f, x from fulbo_parejo.players p,
    lateral (values ('l', learned_rating), ('s', rating_sd), ('b', base_rating)) t(f, x)
  where roster_id = p_roster
  union all
  select 'q:' || mp.match_id || ':' || mp.player_id || ':' || f, x
  from fulbo_parejo.match_participants mp join fulbo_parejo.matches m on m.id = mp.match_id,
    lateral (values ('o', mp.rating_offset), ('a', mp.rating_after), ('s', mp.rating_sd_after)) t(f, x)
  where m.roster_id = p_roster;
$$;

-- Compare the current (possibly incremental) state with a full replay, then put
-- the incremental snapshot back so the chain keeps resuming from it.
create function pg_temp.assert_equals_full(p_roster uuid, p_label text) returns void language plpgsql as $$
declare
  v_state fulbo_parejo.roster_rating_state%rowtype;
  v_full fulbo_parejo.roster_rating_state%rowtype;
  v_diff numeric;
  v_state_diff double precision;
begin
  select * into strict v_state from fulbo_parejo.roster_rating_state where roster_id = p_roster;
  create temp table before_full on commit drop as select * from pg_temp.outputs(p_roster);
  delete from fulbo_parejo.roster_rating_state where roster_id = p_roster;
  perform fulbo_parejo.replay_roster_ratings(p_roster);
  select * into strict v_full from fulbo_parejo.roster_rating_state where roster_id = p_roster;
  if v_full.last_mode <> 'full' then raise exception '% expected a forced full replay', p_label; end if;
  select coalesce(max(abs(coalesce(a.v, 1e9) - coalesce(b.v, -1e9))), 0) into v_diff
  from before_full a full join pg_temp.outputs(p_roster) b using (k)
  where a.v is distinct from b.v;
  if v_diff > 0.000001 then raise exception '% outputs differ from full replay by %', p_label, v_diff; end if;
  select coalesce(max(abs(a - b)), 0) into v_state_diff
  from unnest(v_state.mu || v_state.cov, v_full.mu || v_full.cov) u(a, b);
  if v_state.player_ids <> v_full.player_ids or v_state.last_order is distinct from v_full.last_order
     or v_state.inputs_digest <> v_full.inputs_digest or v_state_diff > 1e-9 then
    raise exception '% snapshot differs from full replay (state diff %)', p_label, v_state_diff;
  end if;
  update fulbo_parejo.roster_rating_state set mu = v_state.mu, cov = v_state.cov, last_mode = v_state.last_mode,
    incremental_count = v_state.incremental_count where roster_id = p_roster;
  drop table before_full;
end;
$$;

-- Insert a random completed match; p_order null means "append now".
create function pg_temp.add_match(p_roster uuid, p_order bigint) returns uuid language plpgsql as $$
declare
  v_match uuid;
  v_size integer := 2 + floor(random() * 4)::integer;
  v_outcome text := (array['team_one', 'team_two', 'draw'])[1 + floor(random() * 3)::integer];
begin
  insert into fulbo_parejo.matches(roster_id, team_size, status, rating_order, rating_scale)
  values (p_roster, v_size, 'completed', coalesce(p_order, nextval('fulbo_parejo.rating_timeline_order')),
    fulbo_parejo.roster_rating_scale(p_roster)) returning id into v_match;
  insert into fulbo_parejo.match_participants(match_id, player_id, team, ordinal, rating_offset, performance_rating)
  select v_match, id, case when rn <= v_size then 1 else 2 end,
    case when rn <= v_size then rn - 1 else rn - v_size - 1 end, 0, (floor(random() * 5) - 2)::smallint
  from (select id, row_number() over (order by random()) rn
        from fulbo_parejo.players where roster_id = p_roster and archived_at is null) z
  where rn <= 2 * v_size;
  -- Some matches carry guests (20261211200000_guest_match_results), which the replay marginalises.
  if random() < 0.25 then
    insert into fulbo_parejo.match_guests(match_id, name, team, ordinal)
    select v_match, 'Guest ' || g, (1 + g % 2)::smallint, g / 2 from generate_series(0, floor(random() * 3)::integer) g;
  end if;
  insert into fulbo_parejo.match_results(match_id, outcome, goal_difference)
  values (v_match, v_outcome, case when v_outcome = 'draw' then 0
    when random() < 0.15 then null else floor(random() * 9)::integer end);
  return v_match;
end;
$$;

create function pg_temp.random_player(p_roster uuid) returns uuid language sql as $$
  select id from fulbo_parejo.players where roster_id = p_roster and archived_at is null order by random() limit 1;
$$;

do $test$
declare
  v_roster uuid;
  v_seed integer;
  v_step integer;
  v_roll double precision;
  v_op text;
  v_expected text;
  v_count_before bigint;
  v_state fulbo_parejo.roster_rating_state%rowtype;
  v_player uuid;
  v_base numeric;
  v_scale integer;
  v_order bigint;
  v_incremental integer := 0;
  v_full integer := 0;
begin
  foreach v_seed in array array[1, 2, 3] loop
    perform setseed(v_seed / 10.0);
    foreach v_roster in array array['22000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000002']::uuid[] loop
      v_scale := fulbo_parejo.roster_rating_scale(v_roster);
      perform fulbo_parejo.replay_roster_ratings(v_roster);
      for v_step in 1..60 loop
        select incremental_count into v_count_before from fulbo_parejo.roster_rating_state where roster_id = v_roster;
        v_roll := random();
        v_expected := 'full';
        if v_roll < 0.50 then
          v_op := 'append'; v_expected := 'incremental';
          perform pg_temp.add_match(v_roster, null);
        elsif v_roll < 0.55 then
          v_op := 'append two'; v_expected := 'incremental';
          perform pg_temp.add_match(v_roster, null);
          perform pg_temp.add_match(v_roster, null);
        elsif v_roll < 0.58 then
          v_op := 'no change'; v_expected := 'incremental';
        elsif v_roll < 0.60 then
          v_op := 'archive'; v_expected := 'incremental';
          v_player := pg_temp.random_player(v_roster);
          update fulbo_parejo.players set archived_at = now()
          where id = v_player
            and (select count(*) from fulbo_parejo.players where roster_id = v_roster and archived_at is null) > 10;
        elsif v_roll < 0.66 then
          v_op := 'edit result';
          update fulbo_parejo.match_results set outcome = case when outcome = 'team_two' then 'team_one' else 'team_two' end, goal_difference = 1 + floor(random() * 4)::integer
          where match_id = (select m.id from fulbo_parejo.matches m join fulbo_parejo.match_results r on r.match_id = m.id
                            where m.roster_id = v_roster order by random() limit 1);
          if not found then v_expected := 'incremental'; end if;
        elsif v_roll < 0.70 then
          v_op := 'delete match';
          delete from fulbo_parejo.matches
          where id = (select id from fulbo_parejo.matches where roster_id = v_roster order by random() limit 1);
          if not found then v_expected := 'incremental'; end if;
        elsif v_roll < 0.75 then
          v_op := 'back-dated match';
          select min(rating_order) + floor(random() * (max(rating_order) - min(rating_order)))::bigint into v_order
          from fulbo_parejo.matches where roster_id = v_roster;
          if v_order is null then v_expected := 'incremental'; end if; -- nothing to date it before
          perform pg_temp.add_match(v_roster, v_order);
        elsif v_roll < 0.80 then
          v_op := 'base edit';
          v_player := pg_temp.random_player(v_roster);
          select base_rating into v_base from fulbo_parejo.players where id = v_player;
          insert into fulbo_parejo.player_rating_events(rating_order, roster_id, player_id, base_before, base_after)
          values (nextval('fulbo_parejo.rating_timeline_order'), v_roster, v_player, v_base, least(v_scale, v_base + 0.5));
          update fulbo_parejo.players set base_rating = least(v_scale, v_base + 0.5) where id = v_player;
        elsif v_roll < 0.84 then
          v_op := 'reset';
          insert into fulbo_parejo.player_rating_events(rating_order, roster_id, player_id)
          values (nextval('fulbo_parejo.rating_timeline_order'), v_roster, pg_temp.random_player(v_roster));
        elsif v_roll < 0.89 then
          v_op := 'assessment';
          insert into fulbo_parejo.player_rating_events(rating_order, roster_id, player_id, assessed_rating)
          values (nextval('fulbo_parejo.rating_timeline_order'), v_roster, pg_temp.random_player(v_roster),
            round((random() * v_scale)::numeric, 4));
        elsif v_roll < 0.93 then
          v_op := 'new player';
          insert into fulbo_parejo.players(roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
          values (v_roster, 'New', v_scale * 0.5, v_scale * 0.5, v_scale * 0.5, 'N', '#000000');
        elsif v_roll < 0.96 then
          v_op := 'prior change';
          v_player := pg_temp.random_player(v_roster);
          v_base := 0.5 + round((random() * v_scale * 0.15)::numeric, 2);
          update fulbo_parejo.players set prior_sd = v_base
          where id = v_player and prior_sd is distinct from v_base;
          if not found then v_expected := 'incremental'; end if;
        else
          v_op := 'performance edit';
          update fulbo_parejo.match_participants set performance_rating = -performance_rating + case when performance_rating = 0 then 1 else 0 end
          where (match_id, player_id) = (select mp.match_id, mp.player_id from fulbo_parejo.match_participants mp
            join fulbo_parejo.matches m on m.id = mp.match_id where m.roster_id = v_roster order by random() limit 1);
          if not found then v_expected := 'incremental'; end if;
        end if;

        perform fulbo_parejo.replay_roster_ratings(v_roster);
        select * into strict v_state from fulbo_parejo.roster_rating_state where roster_id = v_roster;
        if v_state.last_mode <> v_expected then
          raise exception 'seed % step % (%): expected % replay, got %', v_seed, v_step, v_op, v_expected, v_state.last_mode;
        end if;
        if v_expected = 'incremental' then
          v_incremental := v_incremental + 1;
          if v_state.incremental_count <> v_count_before + 1 then
            raise exception 'seed % step % (%): incremental counter did not advance', v_seed, v_step, v_op;
          end if;
        else
          v_full := v_full + 1;
        end if;
        perform pg_temp.assert_equals_full(v_roster, format('seed %s step %s (%s)', v_seed, v_step, v_op));
      end loop;
    end loop;
  end loop;
  if v_incremental < 150 or v_full < 60 then
    raise exception 'property run too thin: % incremental, % full', v_incremental, v_full;
  end if;
  raise notice 'equivalence held on % incremental and % full replays', v_incremental, v_full;

  -- The session time zone is not a replay input: an append stays incremental.
  perform set_config('TimeZone', 'Asia/Tokyo', true);
  perform pg_temp.add_match('22000000-0000-0000-0000-000000000001', null);
  perform fulbo_parejo.replay_roster_ratings('22000000-0000-0000-0000-000000000001');
  if (select last_mode from fulbo_parejo.roster_rating_state where roster_id = '22000000-0000-0000-0000-000000000001') <> 'incremental' then
    raise exception 'a time zone change forced a full replay';
  end if;
  perform pg_temp.assert_equals_full('22000000-0000-0000-0000-000000000001', 'time zone');
  perform set_config('TimeZone', 'UTC', true);

  -- A snapshot written by different model code is never resumed.
  perform pg_temp.add_match('22000000-0000-0000-0000-000000000001', null);
  update fulbo_parejo.roster_rating_state set model_digest = 'other model' where roster_id = '22000000-0000-0000-0000-000000000001';
  perform fulbo_parejo.replay_roster_ratings('22000000-0000-0000-0000-000000000001');
  if (select last_mode from fulbo_parejo.roster_rating_state where roster_id = '22000000-0000-0000-0000-000000000001') <> 'full' then
    raise exception 'a snapshot from other model code was resumed';
  end if;
  -- A missing snapshot only costs a full replay.
  delete from fulbo_parejo.roster_rating_state where roster_id = '22000000-0000-0000-0000-000000000001';
  perform pg_temp.add_match('22000000-0000-0000-0000-000000000001', null);
  perform fulbo_parejo.replay_roster_ratings('22000000-0000-0000-0000-000000000001');
  if (select last_mode from fulbo_parejo.roster_rating_state where roster_id = '22000000-0000-0000-0000-000000000001') <> 'full' then
    raise exception 'a missing snapshot did not force a full replay';
  end if;
end;
$test$;

-- The public write path appends incrementally and keeps equivalence.
set local request.jwt.claim.sub = '12000000-0000-0000-0000-000000000001';
set local role authenticated;
do $rpc$
declare
  v_ids uuid[];
  v_count bigint;
begin
  select array_agg(id order by name) into v_ids from fulbo_parejo.players
  where roster_id = '22000000-0000-0000-0000-000000000001' and archived_at is null;
  perform fulbo_parejo.record_match('22000000-0000-0000-0000-000000000001',
    to_jsonb(v_ids[1:2]), to_jsonb(v_ids[3:4]), null, 'team_one', 2,
    (select jsonb_agg(jsonb_build_object('player_id', id, 'performance_rating', 0)) from unnest(v_ids[1:4]) id));
end;
$rpc$;
reset role;
do $after_rpc$
begin
  if (select last_mode from fulbo_parejo.roster_rating_state where roster_id = '22000000-0000-0000-0000-000000000001') <> 'incremental' then
    raise exception 'record_match did not take the incremental path';
  end if;
  perform pg_temp.assert_equals_full('22000000-0000-0000-0000-000000000001', 'record_match');
end;
$after_rpc$;

-- Clients cannot read or call the cache.
set local role authenticated;
do $grants$
begin
  begin
    perform 1 from fulbo_parejo.roster_rating_state;
    raise exception 'authenticated read roster_rating_state';
  exception when insufficient_privilege then null;
  end;
  begin
    perform fulbo_parejo.replay_roster_ratings_incremental('22000000-0000-0000-0000-000000000001');
    raise exception 'authenticated called the incremental replay';
  exception when insufficient_privilege then null;
  end;
end;
$grants$;
reset role;

-- Deleting a roster removes its snapshot (matches go first: participants restrict player deletes).
delete from fulbo_parejo.matches where roster_id = '22000000-0000-0000-0000-000000000002';
delete from fulbo_parejo.rosters where id = '22000000-0000-0000-0000-000000000002';
do $cascade$
begin
  if exists (select 1 from fulbo_parejo.roster_rating_state where roster_id = '22000000-0000-0000-0000-000000000002') then
    raise exception 'snapshot survived its roster';
  end if;
end;
$cascade$;
rollback;
