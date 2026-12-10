SET search_path TO fulbo_parejo, public;
\if :{?directory}
INSERT INTO rosters (id, owner_id, name, created_at, updated_at)
SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, u.id, 'Synthetic extra roster ' || n, '2026-07-01', '2026-07-01'
FROM generate_series(100,109) n CROSS JOIN auth.users u WHERE email = 'admin@fixture.invalid';
\elif :{?positions_wide}
UPDATE players SET preferred_position = cases.position
FROM (VALUES (14,'DFI'), (15,'DFD'), (16,'MD'), (17,'MI'), (18,'EI'), (19,'ED')) AS cases(n,position)
WHERE players.id = ('00000000-0000-4000-8000-' || lpad(cases.n::text, 12, '0'))::uuid;
\else
INSERT INTO admin_users SELECT id, 'superadmin' FROM auth.users WHERE email = 'admin@fixture.invalid';
INSERT INTO rosters SELECT '00000000-0000-4000-8000-000000000001', id, 'Synthetic secret roster', '2026-08-01', '2026-08-02' FROM auth.users WHERE email = 'owner@fixture.invalid';
INSERT INTO roster_access SELECT '00000000-0000-4000-8000-000000000001', id, 'technical', '2026-08-01' FROM auth.users WHERE email = 'coach@fixture.invalid';
INSERT INTO players (id, roster_id, name, preferred_position, base_rating, created_at) VALUES ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Synthetic secret player', 'PO', 96.31415, '2026-08-01');
INSERT INTO players (id, roster_id, name, preferred_position, created_at)
SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  '00000000-0000-4000-8000-000000000001', name, position, '2026-08-01'
FROM (VALUES (11,'Cora','DFC'), (12,'Dana','MC'), (13,'Emi','DC'),
  (14,'Legacy goalkeeper','goalkeeper'), (15,'Legacy defender','defender'),
  (16,'Legacy midfielder','midfielder'), (17,'Legacy forward','forward'),
  (18,'No position',NULL), (19,'Unknown position','invalid')) AS fixture(n,name,position);
INSERT INTO matches VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 5, 'completed', 100, '2026-08-01', '2026-08-20');
INSERT INTO match_participants VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', 1, 0, 42.98765, NULL);
INSERT INTO match_results VALUES ('00000000-0000-4000-8000-000000000003', 'draw', 0, '2026-08-04');
INSERT INTO roster_invitations VALUES ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', '2026-08-03', '2026-08-02', NULL, NULL, '2026-08-01', 'fixture-token');
\endif
