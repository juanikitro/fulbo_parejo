-- Apply the production migration chain to an isolated database before running this file.
-- Pins the favourite in the public match reading: closed categories only (team 0/1 and an edge),
-- absent on older readings, and never a number or any extra key.
begin;
insert into auth.users(id) values ('13000000-0000-0000-0000-000000000011');
insert into fulbo_parejo.rosters(id, owner_id, name) values
  ('23000000-0000-0000-0000-000000000011', '13000000-0000-0000-0000-000000000011', 'Los del viernes');

create function pg_temp.player(p_name text) returns jsonb language sql as $$
  select jsonb_build_object('name', p_name, 'icon', '⚽', 'color', '#ff8800', 'position', null, 'secondary', false, 'guest', false)
$$;
create function pg_temp.lineup() returns jsonb language sql as $$
  select jsonb_build_object('teams', jsonb_build_array(
    jsonb_build_object('name', 'Equipo Claro', 'players', jsonb_build_array(pg_temp.player('Ana'), pg_temp.player('Beto'))),
    jsonb_build_object('name', 'Equipo Oscuro', 'players', jsonb_build_array(pg_temp.player('Ceci'), pg_temp.player('Dani')))),
    'unassigned', null)
$$;
create function pg_temp.reading(p_extra jsonb default '{}') returns jsonb language sql as $$
  select '{"verdict":"picante","partnerships":[["Ana","Beto"],null]}'::jsonb || p_extra
$$;
select set_config('request.jwt.claim.sub', '13000000-0000-0000-0000-000000000011', true);
set local role authenticated;

-- 1. Accepted: the previous two-key reading, an explicit "no favourite" and each team with each edge.
create temp table t_valid(label text, reading jsonb);
insert into t_valid values
  ('previous reading', pg_temp.reading()),
  ('no favourite', pg_temp.reading('{"favourite": null}')),
  ('Claro leve', pg_temp.reading('{"favourite": {"team": 0, "edge": "leve"}}')),
  ('Oscuro claro', pg_temp.reading('{"favourite": {"team": 1, "edge": "claro"}}')),
  ('Claro amplio', pg_temp.reading('{"favourite": {"edge": "amplio", "team": 0}}'));
do $$
declare
  r record;
  v_token text;
  v_read jsonb;
begin
  for r in select * from t_valid loop
    select token into v_token from fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000011', null, null, null, pg_temp.lineup(), r.reading);
    v_read := fulbo_parejo.get_public_match(v_token);
    if v_read->'reading' <> r.reading then raise exception 'round trip changed % into %', r.label, v_read->'reading'; end if;
  end loop;
end $$;

-- 2. Rejected: numbers, free text, unknown edges or teams, extra or missing keys.
create temp table t_invalid(label text, reading jsonb);
insert into t_invalid values
  ('expected margin smuggled', pg_temp.reading('{"favourite": {"team": 0, "edge": "leve", "margin": 1.28}}')),
  ('team means smuggled', pg_temp.reading('{"favourite": {"team": 0, "edge": "leve"}, "means": [63.2, 71.7]}')),
  ('free-text favourite', pg_temp.reading('{"favourite": "Oscuro gana fácil"}')),
  ('numeric favourite', pg_temp.reading('{"favourite": 1}')),
  ('third team', pg_temp.reading('{"favourite": {"team": 2, "edge": "claro"}}')),
  ('team as text', pg_temp.reading('{"favourite": {"team": "0", "edge": "claro"}}')),
  ('fractional team', pg_temp.reading('{"favourite": {"team": 0.5, "edge": "claro"}}')),
  ('unknown edge', pg_temp.reading('{"favourite": {"team": 0, "edge": "paliza"}}')),
  ('missing edge', pg_temp.reading('{"favourite": {"team": 0}}')),
  ('missing team', pg_temp.reading('{"favourite": {"edge": "leve"}}')),
  ('favourite as array', pg_temp.reading('{"favourite": [0, "leve"]}'));
do $$
declare r record;
begin
  for r in select * from t_invalid loop
    begin
      perform fulbo_parejo.create_public_match('23000000-0000-0000-0000-000000000011', null, null, null, pg_temp.lineup(), r.reading);
      raise exception 'accepted: %', r.label;
    exception when invalid_parameter_value then null;
    end;
  end loop;
end $$;

-- 3. The validator stays private: no client role can call it directly.
reset role;
do $$ begin
  if has_function_privilege('anon', 'fulbo_parejo.public_match_valid_reading(jsonb, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'fulbo_parejo.public_match_valid_reading(jsonb, jsonb)', 'execute') then
    raise exception 'public_match_valid_reading is callable by a client role';
  end if;
end $$;

rollback;
\echo 'PASS: public_match_favourite'
