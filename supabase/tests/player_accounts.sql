-- Apply the production migration chain to an isolated database before running this file.
-- Linked player accounts: a DT links a Jugador to a Google account with a one-player
-- link; the linked account reads only its own player through RPCs. Denial cases
-- prove it can read nothing else (other players' ratings, matches, roster access lists).
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, raw_user_meta_data) values
  ('14000000-0000-0000-0000-000000000001', '{"name":"Owner"}'),
  ('14000000-0000-0000-0000-000000000002', '{"name":"Technical"}'),
  ('14000000-0000-0000-0000-000000000003', '{"name":"Player access"}'),
  ('14000000-0000-0000-0000-000000000004', '{"full_name":"Linked One"}'),
  ('14000000-0000-0000-0000-000000000005', '{"name":"Linked Two"}'),
  ('14000000-0000-0000-0000-000000000006', '{"name":"Outsider"}');
insert into fulbo_parejo.rosters(id, owner_id, name) values
  ('24000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000001', 'Los del jueves'),
  ('24000000-0000-0000-0000-000000000002', '14000000-0000-0000-0000-000000000006', 'Otro');
insert into fulbo_parejo.roster_access(roster_id, user_id, role) values
  ('24000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000002', 'technical'),
  ('24000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000003', 'player');
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color, preferred_position, archived_at) values
  ('34000000-0000-0000-0000-00000000000a', '24000000-0000-0000-0000-000000000001', 'Ana', 61, 61, 61, 'A', '#ff0000', 'MC', null),
  ('34000000-0000-0000-0000-00000000000b', '24000000-0000-0000-0000-000000000001', 'Beto', 72.5, 72.5, 72.5, 'B', '#00ff00', 'DC', null),
  ('34000000-0000-0000-0000-00000000000c', '24000000-0000-0000-0000-000000000001', 'Caro', 55, 55, 55, 'C', '#0000ff', 'PO', null),
  ('34000000-0000-0000-0000-00000000000d', '24000000-0000-0000-0000-000000000001', 'Dani', 66, 66, 66, 'D', '#000000', null, null),
  ('34000000-0000-0000-0000-00000000000e', '24000000-0000-0000-0000-000000000001', 'Archivado', 50, 50, 50, 'E', '#000000', null, now()),
  ('34000000-0000-0000-0000-00000000000f', '24000000-0000-0000-0000-000000000002', 'Zeta', 70, 70, 70, 'Z', '#000000', null, null);

create temp table tokens(name text primary key, token text);
grant all on tokens to authenticated, anon;
create function pg_temp.as_user(p_user text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.expect_error(p_sql text, p_message text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected failure: %', p_sql;
exception when others then
  if sqlerrm = 'expected failure: ' || p_sql then raise; end if;
  if p_message is not null and position(p_message in sqlerrm) = 0 then
    raise exception 'wrong error for %: % (expected %)', p_sql, sqlerrm, p_message;
  end if;
end;
$$;

do $test$
declare
  owner constant text := '14000000-0000-0000-0000-000000000001';
  technical constant text := '14000000-0000-0000-0000-000000000002';
  player_access constant text := '14000000-0000-0000-0000-000000000003';
  linked_one constant text := '14000000-0000-0000-0000-000000000004';
  linked_two constant text := '14000000-0000-0000-0000-000000000005';
  outsider constant text := '14000000-0000-0000-0000-000000000006';
  roster constant uuid := '24000000-0000-0000-0000-000000000001';
  ana constant uuid := '34000000-0000-0000-0000-00000000000a';
  beto constant uuid := '34000000-0000-0000-0000-00000000000b';
  caro constant uuid := '34000000-0000-0000-0000-00000000000c';
  dani constant uuid := '34000000-0000-0000-0000-00000000000d';
  v_token text;
  v_card jsonb;
  v_match uuid;
  v_count integer;
  v_text text;
  v_secret text;
begin
  -- Two matches with Ana and one without her.
  perform pg_temp.as_user(owner);
  perform fulbo_parejo.record_match(roster, jsonb_build_array(ana, beto), jsonb_build_array(caro, dani), null, 'team_one', 2,
    jsonb_build_array(jsonb_build_object('player_id', ana, 'performance_rating', 2, 'goals', 1), jsonb_build_object('player_id', beto, 'performance_rating', 0),
      jsonb_build_object('player_id', caro, 'performance_rating', -1), jsonb_build_object('player_id', dani, 'performance_rating', 0)));
  perform fulbo_parejo.record_match_with_guests(roster, jsonb_build_array(ana), jsonb_build_array(beto), null, 'draw', null,
    jsonb_build_array(jsonb_build_object('player_id', ana, 'performance_rating', 0), jsonb_build_object('player_id', beto, 'performance_rating', 0)),
    '[{"name":"Primo","team":1,"goals":0},{"name":"Vecino","team":2,"goals":null}]');
  perform fulbo_parejo.record_match(roster, jsonb_build_array(beto), jsonb_build_array(caro), null, 'team_two', 1,
    jsonb_build_array(jsonb_build_object('player_id', beto, 'performance_rating', 0), jsonb_build_object('player_id', caro, 'performance_rating', 0)));

  -- Only managers create links, never for an archived or foreign player.
  perform pg_temp.as_user(technical);
  select token into v_token from fulbo_parejo.create_player_link(ana);
  if length(v_token) <> 64 then raise exception 'token should be 64 hex chars'; end if;
  insert into tokens values ('ana', v_token);
  insert into tokens select 'beto', token from fulbo_parejo.create_player_link(beto);
  perform pg_temp.expect_error(format('select fulbo_parejo.create_player_link(%L)', '34000000-0000-0000-0000-00000000000e'), 'archivado');
  perform pg_temp.expect_error(format('select fulbo_parejo.create_player_link(%L)', '34000000-0000-0000-0000-00000000000f'), 'permiso');
  perform pg_temp.as_user(player_access);
  perform pg_temp.expect_error(format('select fulbo_parejo.create_player_link(%L)', ana), 'permiso');
  perform pg_temp.expect_error(format('select * from fulbo_parejo.list_player_accounts(%L)', roster), 'permiso');
  perform pg_temp.as_user(outsider);
  perform pg_temp.expect_error(format('select fulbo_parejo.create_player_link(%L)', ana), 'permiso');
  perform pg_temp.expect_error(format('select * from fulbo_parejo.list_player_accounts(%L)', roster), 'permiso');

  -- Accepting links the signed-in account; reopening is idempotent; others cannot reuse it.
  perform pg_temp.as_user(linked_one);
  if fulbo_parejo.accept_player_link((select token from tokens where name = 'ana')) <> ana then raise exception 'accept returned another player'; end if;
  if fulbo_parejo.accept_player_link((select token from tokens where name = 'ana')) <> ana then raise exception 'reopening should be idempotent'; end if;
  perform pg_temp.expect_error(format('select fulbo_parejo.accept_player_link(%L)', (select token from tokens where name = 'beto')), 'otro jugador de este plantel');
  perform pg_temp.expect_error(format('select fulbo_parejo.accept_player_link(%L)', repeat('0', 64)), 'no es válido');
  perform pg_temp.as_user(linked_two);
  perform pg_temp.expect_error(format('select fulbo_parejo.accept_player_link(%L)', (select token from tokens where name = 'ana')), 'otra cuenta');
  -- A new link for a linked player is refused until it is unlinked.
  perform pg_temp.as_user(owner);
  perform pg_temp.expect_error(format('select fulbo_parejo.create_player_link(%L)', ana), 'ya tiene una cuenta');
  -- An expired link cannot be accepted.
  reset role;
  update fulbo_parejo.player_accounts set invite_expires_at = now() - interval '1 minute' where player_id = beto;
  perform pg_temp.as_user(linked_two);
  perform pg_temp.expect_error(format('select fulbo_parejo.accept_player_link(%L)', (select token from tokens where name = 'beto')), 'venció');

  -- DT view of the links.
  perform pg_temp.as_user(technical);
  select count(*) into v_count from fulbo_parejo.list_player_accounts(roster) a
  where (a.player_id = ana and a.status = 'linked' and a.display_name = 'Linked One')
     or (a.player_id = beto and a.status = 'pending' and a.display_name is null and a.invite_expires_at < now());
  if v_count <> 2 then raise exception 'list_player_accounts returned the wrong rows'; end if;

  -- The linked account: its own card and nothing else.
  perform pg_temp.as_user(linked_one);
  if (select count(*) from fulbo_parejo.list_my_players()) <> 1
     or (select roster_name from fulbo_parejo.list_my_players()) <> 'Los del jueves' then raise exception 'list_my_players is wrong'; end if;
  v_card := fulbo_parejo.get_my_player_card(ana);
  if v_card #>> '{player,name}' <> 'Ana' or (v_card #>> '{player,levelBandFrom}')::int not in (1, 40, 50, 60, 70, 80, 90)
     or v_card ->> 'rosterName' <> 'Los del jueves' or jsonb_array_length(v_card -> 'matches') <> 2 then
    raise exception 'card is incomplete: %', v_card;
  end if;
  -- Other people appear only by name and identity: no rating, vote or goals keys.
  if exists (select 1 from jsonb_array_elements(v_card -> 'matches') m,
               jsonb_array_elements((m -> 'teammates') || (m -> 'opponents')) p, jsonb_object_keys(p) k
             where k not in ('id', 'name', 'icon', 'color', 'guest')) then
    raise exception 'card leaks other players'' data: %', v_card;
  end if;
  if exists (select 1 from jsonb_array_elements(v_card -> 'matches') m, jsonb_object_keys(m) k
             where k not in ('id', 'createdAt', 'result', 'goalDifference', 'goals', 'teammates', 'opponents')) then
    raise exception 'card match has unexpected keys: %', v_card;
  end if;
  -- Band only: the player block has no rating or sigma, the evolution is a 0-100 shape.
  if exists (select 1 from jsonb_object_keys(v_card -> 'player') k
             where k not in ('id', 'name', 'icon', 'color', 'preferredPosition', 'secondaryPosition', 'levelBandFrom', 'archived'))
     or exists (select 1 from jsonb_object_keys(v_card) k where k not in ('player', 'rosterName', 'matches', 'evolution')) then
    raise exception 'card exposes more than the band: %', v_card;
  end if;
  if jsonb_array_length(v_card -> 'evolution') <> 2
     or exists (select 1 from jsonb_array_elements(v_card -> 'evolution') e where jsonb_typeof(e) <> 'number' or e::text !~ '^[0-9]+$' or e::int not between 0 and 100)
     or (select min(e::int) from jsonb_array_elements(v_card -> 'evolution') e) <> 0
     or (select max(e::int) from jsonb_array_elements(v_card -> 'evolution') e) <> 100 then
    raise exception 'evolution is not a normalized shape: %', v_card -> 'evolution';
  end if;
  v_text := v_card::text;
  if position('72.5' in v_text) > 0 or position('performance' in v_text) > 0 or position('ratingAfter' in v_text) > 0
     or position('offset' in v_text) > 0 or position('Sd' in v_text) > 0 then raise exception 'card leaks a rating, sigma or a vote: %', v_text; end if;
  reset role;
  select string_agg(v, ',') into v_secret from (
    select learned_rating::text v from fulbo_parejo.players where id = ana
    union all select rating_after::text from fulbo_parejo.match_participants where player_id = ana and rating_after is not null
    union all select rating_offset::text from fulbo_parejo.match_participants where player_id = ana and rating_offset <> 0) x;
  if exists (select 1 from unnest(string_to_array(v_secret, ',')) v where length(v) > 2 and position(v in v_text) > 0) then
    raise exception 'card contains an exact rating or offset (%): %', v_secret, v_text;
  end if;
  perform pg_temp.as_user(linked_one);
  if (select count(*) from jsonb_array_elements(v_card -> 'matches') m, jsonb_array_elements(m -> 'teammates') p where p ->> 'guest' = 'true') <> 1 then
    raise exception 'guest teammate missing: %', v_card;
  end if;
  -- Denials: another player's card, the tables, roster role, proposal catalog.
  perform pg_temp.expect_error(format('select fulbo_parejo.get_my_player_card(%L)', beto), 'No tenés acceso');
  select count(*) into v_count from fulbo_parejo.players; if v_count <> 0 then raise exception 'linked account reads players (%)', v_count; end if;
  select count(*) into v_count from fulbo_parejo.matches; if v_count <> 0 then raise exception 'linked account reads matches'; end if;
  select count(*) into v_count from fulbo_parejo.match_participants; if v_count <> 0 then raise exception 'linked account reads participants'; end if;
  select count(*) into v_count from fulbo_parejo.match_results; if v_count <> 0 then raise exception 'linked account reads results'; end if;
  select count(*) into v_count from fulbo_parejo.match_guests; if v_count <> 0 then raise exception 'linked account reads guests'; end if;
  perform pg_temp.expect_error('select count(*) from fulbo_parejo.player_accounts', 'permission denied');
  perform pg_temp.expect_error('select count(*) from fulbo_parejo.player_rating_events', 'permission denied');
  -- Since 20261212140000_player_link_grants_player_role the link also makes the account a Jugador:
  -- it plans through the catalog, but still reads no ratings, matches or other cards.
  if fulbo_parejo.get_roster_role(roster) is distinct from 'player' then raise exception 'a player link must grant the Jugador role'; end if;
  if not exists (select 1 from fulbo_parejo.proposal_roster_catalog(roster)) then raise exception 'a linked Jugador must see the catalog'; end if;
  perform pg_temp.expect_error(format('select * from fulbo_parejo.list_player_accounts(%L)', roster), 'permiso');
  perform pg_temp.expect_error(format('select fulbo_parejo.unlink_player_account(%L)', beto), 'permiso');
  if exists (select 1 from fulbo_parejo.list_roster_access(roster)) then raise exception 'linked account lists roster access'; end if;
  -- A Jugador (acceso) account does not see Ana's card either.
  perform pg_temp.as_user(player_access);
  perform pg_temp.expect_error(format('select fulbo_parejo.get_my_player_card(%L)', ana), 'No tenés acceso');
  perform pg_temp.expect_error(format('select fulbo_parejo.unlink_player_account(%L)', ana), 'permiso');
  if exists (select 1 from fulbo_parejo.list_my_players()) then raise exception 'unlinked account lists players'; end if;

  -- An outsider cannot shadow player_accounts with a temp table: every SECURITY
  -- DEFINER function searches pg_temp last.
  perform pg_temp.as_user(outsider);
  create temp table player_accounts(player_id uuid, roster_id uuid, user_id uuid, invite_token_hash text,
    invite_expires_at timestamptz, created_by uuid, created_at timestamptz, linked_at timestamptz);
  insert into pg_temp.player_accounts(player_id, roster_id, user_id, linked_at) values (beto, roster, outsider::uuid, now());
  perform pg_temp.expect_error(format('select fulbo_parejo.get_my_player_card(%L)', beto), 'No tenés acceso');
  if exists (select 1 from fulbo_parejo.list_my_players()) then raise exception 'a temp table shadowed player_accounts in list_my_players'; end if;
  perform pg_temp.expect_error(format('select fulbo_parejo.unlink_player_account(%L)', beto), 'permiso');
  drop table pg_temp.player_accounts;
  reset role;
  if not exists (select 1 from fulbo_parejo.player_accounts where player_id = beto) then raise exception 'shadow unlink removed the real link'; end if;

  -- The linked account can unlink itself; afterwards the card is closed.
  perform pg_temp.as_user(linked_one);
  perform fulbo_parejo.unlink_player_account(ana);
  perform pg_temp.expect_error(format('select fulbo_parejo.get_my_player_card(%L)', ana), 'No tenés acceso');
  -- The DT can relink and unlink; a new link replaces a pending one.
  perform pg_temp.as_user(owner);
  insert into tokens select 'ana2', token from fulbo_parejo.create_player_link(ana);
  insert into tokens select 'ana3', token from fulbo_parejo.create_player_link(ana);
  perform pg_temp.as_user(linked_two);
  perform pg_temp.expect_error(format('select fulbo_parejo.accept_player_link(%L)', (select token from tokens where name = 'ana2')), 'no es válido');
  if fulbo_parejo.accept_player_link((select token from tokens where name = 'ana3')) <> ana then raise exception 'relink failed'; end if;
  perform pg_temp.as_user(technical);
  perform fulbo_parejo.unlink_player_account(ana);
  perform pg_temp.expect_error(format('select fulbo_parejo.unlink_player_account(%L)', ana), 'no tiene');
  perform pg_temp.as_user(linked_two);
  if exists (select 1 from fulbo_parejo.list_my_players()) then raise exception 'unlink left a link'; end if;

  -- Deleting the player deletes its link.
  perform pg_temp.as_user(owner);
  insert into tokens select 'dani', token from fulbo_parejo.create_player_link(dani);
  reset role;
  delete from fulbo_parejo.match_participants where player_id = dani;
  delete from fulbo_parejo.players where id = dani;
  if exists (select 1 from fulbo_parejo.player_accounts where player_id = dani) then raise exception 'link survived its player'; end if;
end;
$test$;

-- Anonymous callers cannot execute any of the RPCs (nor use the schema at all).
do $test$
declare
  v_fn text;
begin
  foreach v_fn in array array['create_player_link(uuid)', 'accept_player_link(text)', 'unlink_player_account(uuid)',
    'list_player_accounts(uuid)', 'list_my_players()', 'get_my_player_card(uuid)'] loop
    if has_function_privilege('anon', 'fulbo_parejo.' || v_fn, 'execute') then raise exception 'anon can execute %', v_fn; end if;
    if not has_function_privilege('authenticated', 'fulbo_parejo.' || v_fn, 'execute') then raise exception 'authenticated cannot execute %', v_fn; end if;
  end loop;
  -- 20261212130000_public_matches grants anon USAGE on the schema for get_public_match only;
  -- anon must still reach nothing of the player accounts.
  if has_table_privilege('anon', 'fulbo_parejo.player_accounts', 'select') then raise exception 'anon can read player_accounts'; end if;
end;
$test$;
-- RLS is on and clients have no table grants.
do $test$
begin
  if not (select relrowsecurity from pg_class where oid = 'fulbo_parejo.player_accounts'::regclass) then raise exception 'RLS off'; end if;
  if has_table_privilege('authenticated', 'fulbo_parejo.player_accounts', 'select')
     or has_table_privilege('anon', 'fulbo_parejo.player_accounts', 'select') then raise exception 'table is granted to clients'; end if;
end;
$test$;
rollback;
