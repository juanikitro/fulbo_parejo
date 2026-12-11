-- Synthetic fixture data only. No production identities or rows.
insert into auth.users (id, raw_user_meta_data) values
  ('10000000-0000-0000-0000-000000000001', '{"name":"Owner"}'),
  ('10000000-0000-0000-0000-000000000002', '{"name":"Technical"}'),
  ('10000000-0000-0000-0000-000000000003', '{"name":"Player"}');

insert into fulbo_parejo.rosters (id, owner_id, name) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Drill roster'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003', 'Second drill roster');

insert into fulbo_parejo.roster_access (roster_id, user_id, role) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'technical'),
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'player');

insert into fulbo_parejo.players (id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color, archived_at) values
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Ada', 6, 7, 6, 'A', '#000000', null),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'Bea', 7, 8, 7, 'B', '#000000', null),
  ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'Archived', 7, 8, 7, 'X', '#000000', now()),
  ('30000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000002', 'Other roster', 7, 8, 7, 'O', '#000000', null);

insert into fulbo_parejo.matches (id, roster_id, team_size, status) values
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1, 'completed'),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 1, 'completed');
insert into fulbo_parejo.match_results (match_id, outcome) values
  ('40000000-0000-0000-0000-000000000001', 'draw'),
  ('40000000-0000-0000-0000-000000000002', 'draw');
insert into fulbo_parejo.match_participants (match_id, player_id, team, ordinal) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1, 0),
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 2, 0),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 1, 0),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 2, 0);

-- Rating timeline: one base edit ordered by the shared sequence (exercises setval checks).
insert into fulbo_parejo.player_rating_events (rating_order, roster_id, player_id, base_before, base_after) values
  (nextval('fulbo_parejo.rating_timeline_order'), '20000000-0000-0000-0000-000000000001',
   '30000000-0000-0000-0000-000000000001', 6, 6.5);

-- Elo snapshot pair from the Bayesian ratings migration (exercises the optional archive tables).
insert into fulbo_parejo.player_elo_backup (player_id, roster_id, base_rating, learned_rating, elo_seed, backed_up_at) values
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 6, 7, 6, now());
insert into fulbo_parejo.match_participant_elo_backup (match_id, player_id, rating_offset, backed_up_at) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 0, now());
