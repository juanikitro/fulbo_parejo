-- Apply after the T4 seed. Keep its stable IDs for the HTTP checks.
-- The extra active squad gives the browser enough players for odd/even,
-- secondary positions, and three-primary-goalkeeper scenarios.
insert into fulbo_parejo.players
  (id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color, preferred_position, secondary_position)
values
  ('30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', 'Cora', 7, 7, 7, 'C', '#444444', 'PO', 'DFC'),
  ('30000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000001', 'Dana', 6, 6, 6, 'D', '#444444', 'PO', 'MC'),
  ('30000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', 'Emi', 8, 8, 8, 'E', '#444444', 'PO', 'DC'),
  ('30000000-0000-0000-0000-000000000008', '20000000-0000-0000-0000-000000000001', 'Fran', 8, 9, 8, 'F', '#444444', 'DFC', 'MC'),
  ('30000000-0000-0000-0000-000000000009', '20000000-0000-0000-0000-000000000001', 'Gabi', 5, 5, 5, 'G', '#444444', 'DC', 'DFI');
