-- Run after player_link_roster_role_fixture.sql (see its header) on the full chain.
-- Accepting a player link also gives the account the Jugador role of the roster when
-- it has no access yet; it never lowers an owner or a Cuerpo técnico. Unlinking (or
-- deleting the player) takes back only a Jugador role that the link itself granted.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, raw_user_meta_data) values
  ('15000000-0000-0000-0000-000000000001', '{"name":"Owner"}'),
  ('15000000-0000-0000-0000-000000000002', '{"name":"Technical"}'),
  ('15000000-0000-0000-0000-000000000003', '{"name":"Invited player"}'),
  ('15000000-0000-0000-0000-000000000004', '{"name":"New player"}'),
  ('15000000-0000-0000-0000-000000000005', '{"name":"Later invited"}'),
  ('15000000-0000-0000-0000-000000000006', '{"name":"Promoted"}'),
  ('15000000-0000-0000-0000-000000000007', '{"name":"Self unlink"}');
insert into fulbo_parejo.rosters(id, owner_id, name) values
  ('25000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000001', 'Los del martes');
insert into fulbo_parejo.roster_access(roster_id, user_id, role) values
  ('25000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000002', 'technical'),
  ('25000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000003', 'player');
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color) values
  ('35000000-0000-0000-0000-00000000000a', '25000000-0000-0000-0000-000000000001', 'Ana', 61, 61, 61, 'X', '#000000'),
  ('35000000-0000-0000-0000-00000000000b', '25000000-0000-0000-0000-000000000001', 'Beto', 72.5, 72.5, 72.5, 'X', '#000000'),
  ('35000000-0000-0000-0000-00000000000c', '25000000-0000-0000-0000-000000000001', 'Caro', 55, 55, 55, 'X', '#000000'),
  ('35000000-0000-0000-0000-00000000000d', '25000000-0000-0000-0000-000000000001', 'Dani', 66, 66, 66, 'X', '#000000'),
  ('35000000-0000-0000-0000-00000000000e', '25000000-0000-0000-0000-000000000001', 'Eli', 50, 50, 50, 'X', '#000000'),
  ('35000000-0000-0000-0000-00000000000f', '25000000-0000-0000-0000-000000000001', 'Fede', 58, 58, 58, 'X', '#000000'),
  ('35000000-0000-0000-0000-000000000010', '25000000-0000-0000-0000-000000000001', 'Gabi', 64, 64, 64, 'X', '#000000');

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
-- Links a player to an account the way the app does: the DT creates the link, the account accepts it.
create function pg_temp.link(p_dt text, p_player uuid, p_account text) returns void language plpgsql as $$
declare v_token text;
begin
  perform pg_temp.as_user(p_dt);
  select token into v_token from fulbo_parejo.create_player_link(p_player);
  perform pg_temp.as_user(p_account);
  perform fulbo_parejo.accept_player_link(v_token);
end;
$$;
create function pg_temp.role_of(p_account text, p_roster uuid) returns text language plpgsql as $$
declare v_role text;
begin
  perform pg_temp.as_user(p_account);
  v_role := fulbo_parejo.get_roster_role(p_roster);
  reset role;
  return v_role;
end;
$$;

do $test$
declare
  owner constant text := '15000000-0000-0000-0000-000000000001';
  technical constant text := '15000000-0000-0000-0000-000000000002';
  invited constant text := '15000000-0000-0000-0000-000000000003';
  newcomer constant text := '15000000-0000-0000-0000-000000000004';
  later_invited constant text := '15000000-0000-0000-0000-000000000005';
  promoted constant text := '15000000-0000-0000-0000-000000000006';
  self_unlink constant text := '15000000-0000-0000-0000-000000000007';
  roster constant uuid := '25000000-0000-0000-0000-000000000001';
  ana constant uuid := '35000000-0000-0000-0000-00000000000a';
  beto constant uuid := '35000000-0000-0000-0000-00000000000b';
  caro constant uuid := '35000000-0000-0000-0000-00000000000c';
  dani constant uuid := '35000000-0000-0000-0000-00000000000d';
  eli constant uuid := '35000000-0000-0000-0000-00000000000e';
  fede constant uuid := '35000000-0000-0000-0000-00000000000f';
  gabi constant uuid := '35000000-0000-0000-0000-000000000010';
  v_count integer;
  v_token text;
begin
  -- 1. An account with no access becomes Jugador of the roster.
  perform pg_temp.link(owner, ana, newcomer);
  if pg_temp.role_of(newcomer, roster) is distinct from 'player' then raise exception 'link did not grant the Jugador role'; end if;
  -- It plans like a Jugador: the catalog opens, ratings and matches stay closed, it cannot save.
  perform pg_temp.as_user(newcomer);
  select count(*) into v_count from fulbo_parejo.proposal_roster_catalog(roster);
  if v_count <> 7 then raise exception 'linked Jugador should see the 7 roster names, saw %', v_count; end if;
  select count(*) into v_count from fulbo_parejo.players; if v_count <> 0 then raise exception 'linked Jugador reads players (%)', v_count; end if;
  select count(*) into v_count from fulbo_parejo.matches; if v_count <> 0 then raise exception 'linked Jugador reads matches'; end if;
  if fulbo_parejo.can_write_roster(roster) then raise exception 'linked Jugador can write the roster'; end if;
  perform pg_temp.expect_error(format(
    'select fulbo_parejo.record_match(%L, %L, %L, null, ''draw'', null, ''[]'')', roster, jsonb_build_array(ana), jsonb_build_array(beto)), null);
  perform pg_temp.expect_error(format('select fulbo_parejo.get_my_player_card(%L)', beto), 'No tenés acceso');
  -- The DT sees the account in Acceso al Plantel as Jugador.
  perform pg_temp.as_user(owner);
  if not exists (select 1 from fulbo_parejo.list_roster_access(roster) where user_id = newcomer::uuid and access_role = 'player') then
    raise exception 'linked account missing from Acceso al Plantel';
  end if;
  -- Unlinking by the DT takes the granted role back.
  perform pg_temp.as_user(technical);
  perform fulbo_parejo.unlink_player_account(ana);
  if pg_temp.role_of(newcomer, roster) is not null then raise exception 'unlink left the granted Jugador role'; end if;

  -- 2. Self unlink also takes it back.
  perform pg_temp.link(technical, beto, self_unlink);
  if pg_temp.role_of(self_unlink, roster) is distinct from 'player' then raise exception 'second link did not grant the role'; end if;
  perform pg_temp.as_user(self_unlink);
  perform fulbo_parejo.unlink_player_account(beto);
  if pg_temp.role_of(self_unlink, roster) is not null then raise exception 'self unlink left the granted role'; end if;

  -- 3. A Cuerpo técnico keeps its role when linked and after unlinking.
  perform pg_temp.link(owner, caro, technical);
  if pg_temp.role_of(technical, roster) <> 'technical' then raise exception 'linking lowered a Cuerpo técnico'; end if;
  perform pg_temp.as_user(owner);
  perform fulbo_parejo.unlink_player_account(caro);
  if pg_temp.role_of(technical, roster) <> 'technical' then raise exception 'unlinking removed a Cuerpo técnico'; end if;

  -- 4. The owner can link its own player; it never gets a roster_access row.
  perform pg_temp.link(owner, dani, owner);
  if pg_temp.role_of(owner, roster) <> 'owner' then raise exception 'owner lost ownership'; end if;
  if exists (select 1 from fulbo_parejo.roster_access where roster_id = roster and user_id = owner::uuid) then raise exception 'owner got a roster_access row'; end if;
  perform pg_temp.as_user(owner);
  perform fulbo_parejo.unlink_player_account(dani);
  if pg_temp.role_of(owner, roster) <> 'owner' then raise exception 'unlink touched the owner'; end if;

  -- 5. A Jugador invited before the link keeps the invited access after unlinking.
  perform pg_temp.link(owner, eli, invited);
  perform pg_temp.as_user(owner);
  perform fulbo_parejo.unlink_player_account(eli);
  if pg_temp.role_of(invited, roster) is distinct from 'player' then raise exception 'unlink removed an invited Jugador'; end if;

  -- 6. A Jugador invited after the link keeps the access too: the invitation makes it its own.
  perform pg_temp.link(owner, fede, later_invited);
  perform pg_temp.as_user(owner);
  select token into v_token from fulbo_parejo.create_roster_invitation(roster, 'player');
  perform pg_temp.as_user(later_invited);
  perform fulbo_parejo.accept_roster_invitation(v_token);
  if pg_temp.role_of(later_invited, roster) is distinct from 'player' then raise exception 'invitation changed the role'; end if;
  perform pg_temp.as_user(owner);
  perform fulbo_parejo.unlink_player_account(fede);
  if pg_temp.role_of(later_invited, roster) is distinct from 'player' then raise exception 'unlink removed access the invitation granted'; end if;

  -- 7. A role the owner changes is the owner's decision: unlinking keeps it.
  perform pg_temp.link(owner, gabi, promoted);
  perform pg_temp.as_user(owner);
  perform fulbo_parejo.update_roster_access_role(roster, promoted::uuid, 'technical');
  perform fulbo_parejo.update_roster_access_role(roster, promoted::uuid, 'player');
  perform fulbo_parejo.unlink_player_account(gabi);
  if pg_temp.role_of(promoted, roster) is distinct from 'player' then raise exception 'unlink removed a role the owner set'; end if;

  -- 8. Deleting a linked player takes back the role its link granted.
  perform pg_temp.as_user(owner);
  perform fulbo_parejo.remove_roster_access(roster, promoted::uuid);
  perform pg_temp.link(owner, gabi, promoted);
  if pg_temp.role_of(promoted, roster) is distinct from 'player' then raise exception 'relink did not grant the role'; end if;
  reset role;
  delete from fulbo_parejo.players where id = gabi;
  if pg_temp.role_of(promoted, roster) is not null then raise exception 'deleting the player left the granted role'; end if;

  -- 9. Clients cannot set the grant marker themselves.
  reset role;
  if has_column_privilege('authenticated', 'fulbo_parejo.roster_access', 'granted_by_player_link', 'insert')
     or has_column_privilege('authenticated', 'fulbo_parejo.roster_access', 'granted_by_player_link', 'update') then
    raise exception 'clients can write granted_by_player_link';
  end if;
end;
$test$;

-- Backfill from player_link_roster_role_fixture.sql: accounts linked before the migration.
do $test$
begin
  if pg_temp.role_of('16000000-0000-0000-0000-000000000002', '26000000-0000-0000-0000-000000000001') is distinct from 'player' then
    raise exception 'backfill did not grant the Jugador role to an account linked before the migration';
  end if;
  if not (select granted_by_player_link from fulbo_parejo.roster_access
          where roster_id = '26000000-0000-0000-0000-000000000001' and user_id = '16000000-0000-0000-0000-000000000002') then
    raise exception 'backfilled access is not marked as granted by the link';
  end if;
  if pg_temp.role_of('16000000-0000-0000-0000-000000000003', '26000000-0000-0000-0000-000000000001') <> 'technical' then
    raise exception 'backfill lowered a Cuerpo técnico';
  end if;
  if exists (select 1 from fulbo_parejo.roster_access where roster_id = '26000000-0000-0000-0000-000000000001'
             and user_id = '16000000-0000-0000-0000-000000000001') then
    raise exception 'backfill gave the owner a roster_access row';
  end if;
end;
$test$;
rollback;
