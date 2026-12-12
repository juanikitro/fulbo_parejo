-- Public match reading: an optional favourite, as closed categories only.
-- See docs/plans/2026-12-11-public-match-page-design.md ("Favourite").
-- The reading may now carry "favourite": null (no favourite) or exactly
-- {"team": 0 | 1, "edge": "leve" | "claro" | "amplio"}. It is derived from team ratings on the
-- client, but only the bucket travels: no margin, mean or any other number. Readings created
-- before this migration (two keys) stay valid, so stored links and cached clients keep working.

create or replace function fulbo_parejo.public_match_valid_reading(p_reading jsonb, p_lineup jsonb)
returns boolean language plpgsql immutable set search_path = fulbo_parejo as $$
declare
  v_pair jsonb;
  v_names text[];
  v_favourite jsonb;
begin
  if not (public_match_has_keys(p_reading, array['verdict', 'partnerships'])
          or public_match_has_keys(p_reading, array['verdict', 'partnerships', 'favourite']))
     or jsonb_typeof(p_reading->'verdict') <> 'string'
     or p_reading->>'verdict' not in ('calcado', 'parejo', 'picante')
     or jsonb_typeof(p_reading->'partnerships') <> 'array'
     or jsonb_array_length(p_reading->'partnerships') <> 2 then
    return false;
  end if;
  v_favourite := p_reading->'favourite';
  if v_favourite is not null and jsonb_typeof(v_favourite) <> 'null'
     and not (public_match_has_keys(v_favourite, array['team', 'edge'])
              and v_favourite->'team' in ('0'::jsonb, '1'::jsonb)
              and jsonb_typeof(v_favourite->'edge') = 'string'
              and v_favourite->>'edge' in ('leve', 'claro', 'amplio')) then
    return false;
  end if;
  for i in 0..1 loop
    v_pair := p_reading->'partnerships'->i;
    continue when jsonb_typeof(v_pair) = 'null';
    if jsonb_typeof(v_pair) <> 'array' or jsonb_array_length(v_pair) <> 2
       or jsonb_typeof(v_pair->0) <> 'string' or jsonb_typeof(v_pair->1) <> 'string'
       or v_pair->>0 = v_pair->>1 then
      return false;
    end if;
    select array_agg(player->>'name') into v_names from jsonb_array_elements(p_lineup->'teams'->i->'players') player;
    if not (v_pair->>0 = any(v_names) and v_pair->>1 = any(v_names)) then return false; end if;
  end loop;
  return true;
end;
$$;

-- create or replace keeps the existing grants; restate the lockdown anyway.
revoke execute on function fulbo_parejo.public_match_valid_reading(jsonb, jsonb) from public, anon, authenticated;
