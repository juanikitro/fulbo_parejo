SET search_path TO fulbo_parejo, public;
INSERT INTO admin_users SELECT id, 'superadmin' FROM auth.users WHERE email = 'admin@fixture.invalid';
INSERT INTO rosters SELECT 1, id, 'Synthetic secret roster', '2026-08-01', '2026-08-02' FROM auth.users WHERE email = 'owner@fixture.invalid';
INSERT INTO roster_members SELECT 1, id, 'technical', '2026-08-01' FROM auth.users WHERE email = 'coach@fixture.invalid';
INSERT INTO players (id, roster_id, name, preferred_position, base_rating, created_at) VALUES (1, 1, 'Synthetic secret player', 'forward', 96.31415, '2026-08-01');
INSERT INTO matches VALUES (1, 1, 5, 'completed', 100, '2026-08-01', '2026-08-20');
INSERT INTO match_participants VALUES (1, 1, 1, 0, 42.98765, NULL);
INSERT INTO match_results VALUES (1, 'draw', 0, '2026-08-04');
INSERT INTO roster_invitations VALUES (1, 1, '2026-08-03', '2026-08-02', NULL, NULL, '2026-08-01');
