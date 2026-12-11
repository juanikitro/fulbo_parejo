-- Fixture for player_link_roster_role.sql. Run it on the migration chain that stops
-- BEFORE 20261212140000_player_link_grants_player_role.sql, then apply that migration
-- (twice, to prove it is idempotent) and the rest of the chain, then run
-- player_link_roster_role.sql. It commits on purpose: the accounts linked before the
-- migration must survive it so the backfill can be checked. Only for disposable test
-- databases.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, raw_user_meta_data) values
  ('16000000-0000-0000-0000-000000000001', '{"name":"Fixture owner"}'),
  ('16000000-0000-0000-0000-000000000002', '{"name":"Linked before"}'),
  ('16000000-0000-0000-0000-000000000003', '{"name":"Technical linked before"}');
insert into fulbo_parejo.rosters(id, owner_id, name) values
  ('26000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', 'Backfill');
insert into fulbo_parejo.roster_access(roster_id, user_id, role) values
  ('26000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000003', 'technical');
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color) values
  ('36000000-0000-0000-0000-00000000000a', '26000000-0000-0000-0000-000000000001', 'Before', 60, 60, 60, 'X', '#000000'),
  ('36000000-0000-0000-0000-00000000000b', '26000000-0000-0000-0000-000000000001', 'Tech', 60, 60, 60, 'X', '#000000'),
  ('36000000-0000-0000-0000-00000000000c', '26000000-0000-0000-0000-000000000001', 'Owner self', 60, 60, 60, 'X', '#000000');
insert into fulbo_parejo.player_accounts(player_id, roster_id, user_id, linked_at) values
  ('36000000-0000-0000-0000-00000000000a', '26000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000002', now()),
  ('36000000-0000-0000-0000-00000000000b', '26000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000003', now()),
  ('36000000-0000-0000-0000-00000000000c', '26000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', now());
commit;
