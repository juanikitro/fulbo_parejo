CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator LOGIN NOINHERIT PASSWORD 'local-rest-fixture';
GRANT anon, authenticated, service_role TO authenticator;

CREATE SCHEMA auth;
CREATE SCHEMA fulbo_parejo;
GRANT USAGE ON SCHEMA fulbo_parejo TO anon, authenticated, service_role;
SET search_path TO fulbo_parejo, public;
CREATE TABLE admin_users (user_id uuid PRIMARY KEY, role text NOT NULL CHECK (role = 'superadmin'));
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;

CREATE TABLE rosters (id int PRIMARY KEY, owner_id uuid, name text, created_at timestamptz, updated_at timestamptz);
CREATE TABLE roster_members (roster_id int, user_id uuid, role text, created_at timestamptz);
CREATE TABLE players (id int PRIMARY KEY, roster_id int, name text, archived_at timestamptz, preferred_position text, icon text, color text, base_rating numeric, learned_rating numeric, elo_seed numeric, created_at timestamptz, updated_at timestamptz);
CREATE TABLE matches (id int PRIMARY KEY, roster_id int, team_size int, status text, rating_scale int, created_at timestamptz, updated_at timestamptz);
CREATE TABLE match_participants (match_id int, player_id int, team int, ordinal int, rating_offset numeric, performance_rating int);
CREATE TABLE match_results (match_id int PRIMARY KEY, outcome text, goal_difference int, recorded_at timestamptz);
CREATE TABLE roster_invitations (id int PRIMARY KEY, roster_id int, expires_at timestamptz, accepted_at timestamptz, accepted_by uuid, created_by uuid, created_at timestamptz);

GRANT SELECT ON ALL TABLES IN SCHEMA fulbo_parejo TO service_role;
