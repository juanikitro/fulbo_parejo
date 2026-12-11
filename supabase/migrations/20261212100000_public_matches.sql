-- Public match page: a read-only, unguessable link to a frozen match lineup.
-- See docs/plans/2026-12-11-public-match-page-design.md.
-- The table is never readable by any client role. Managers create and revoke links through
-- RPCs; anyone holding the token reads a minimal projection through get_public_match.
-- Stored data is a snapshot of names, icons, colours and assigned positions plus a reading
-- made of closed enums: no player ids, no ratings, no roster name, no account data.

create table fulbo_parejo.public_matches (
  id uuid primary key default gen_random_uuid(),
  roster_id uuid not null references fulbo_parejo.rosters(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  venue text check (venue = btrim(venue) and char_length(venue) between 1 and 60),
  kickoff_date date,
  kickoff_time time(0),
  lineup jsonb not null,
  reading jsonb not null
);
create index public_matches_roster_created on fulbo_parejo.public_matches (roster_id, created_at desc);
alter table fulbo_parejo.public_matches enable row level security;
-- No policy on purpose: every read and write goes through the security definer functions below.
revoke all on fulbo_parejo.public_matches from public, anon, authenticated;

-- Validators are plpgsql so every type check runs before the call that needs it
-- (jsonb_object_keys or jsonb_array_length raise on the wrong type).
-- Exactly these keys, so a client cannot smuggle extra fields (a rating, an id) into the snapshot.
create function fulbo_parejo.public_match_has_keys(p_value jsonb, p_keys text[])
returns boolean language plpgsql immutable set search_path = fulbo_parejo as $$
begin
  if p_value is null or jsonb_typeof(p_value) <> 'object' then return false; end if;
  return (select coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(p_value) k)
    = (select array_agg(k order by k) from unnest(p_keys) k);
end;
$$;

create function fulbo_parejo.public_match_valid_name(p_value jsonb, p_max integer)
returns boolean language plpgsql immutable set search_path = fulbo_parejo as $$
begin
  if p_value is null or jsonb_typeof(p_value) <> 'string' then return false; end if;
  return p_value #>> '{}' = btrim(p_value #>> '{}') and char_length(p_value #>> '{}') between 1 and p_max;
end;
$$;

create function fulbo_parejo.public_match_valid_player(p_player jsonb)
returns boolean language plpgsql immutable set search_path = fulbo_parejo as $$
begin
  if not public_match_has_keys(p_player, array['name', 'icon', 'color', 'position', 'secondary', 'guest']) then return false; end if;
  return public_match_valid_name(p_player->'name', 60)
    and public_match_valid_name(p_player->'icon', 16)
    and jsonb_typeof(p_player->'color') = 'string' and coalesce(p_player->>'color' ~ '^#[0-9A-Fa-f]{6}$', false)
    and (jsonb_typeof(p_player->'position') = 'null'
      or (jsonb_typeof(p_player->'position') = 'string'
        and p_player->>'position' in ('PO', 'DFI', 'DFC', 'DFD', 'MC', 'MD', 'MI', 'DC', 'EI', 'ED')))
    and jsonb_typeof(p_player->'secondary') = 'boolean'
    and jsonb_typeof(p_player->'guest') = 'boolean';
end;
$$;

create function fulbo_parejo.public_match_valid_lineup(p_lineup jsonb)
returns boolean language plpgsql immutable set search_path = fulbo_parejo as $$
declare
  v_team jsonb;
  v_player jsonb;
begin
  if not public_match_has_keys(p_lineup, array['teams', 'unassigned'])
     or jsonb_typeof(p_lineup->'teams') <> 'array' or jsonb_array_length(p_lineup->'teams') <> 2
     or not (jsonb_typeof(p_lineup->'unassigned') = 'null' or public_match_valid_player(p_lineup->'unassigned')) then
    return false;
  end if;
  for v_team in select value from jsonb_array_elements(p_lineup->'teams') loop
    if not public_match_has_keys(v_team, array['name', 'players'])
       or not public_match_valid_name(v_team->'name', 30)
       or jsonb_typeof(v_team->'players') <> 'array'
       or jsonb_array_length(v_team->'players') not between 1 and 16 then
      return false;
    end if;
    for v_player in select value from jsonb_array_elements(v_team->'players') loop
      if not public_match_valid_player(v_player) then return false; end if;
    end loop;
  end loop;
  return true;
end;
$$;

-- The reading is closed enums plus, per team, an optional pair of two distinct teammates' names.
-- Call only with a lineup that passed public_match_valid_lineup.
create function fulbo_parejo.public_match_valid_reading(p_reading jsonb, p_lineup jsonb)
returns boolean language plpgsql immutable set search_path = fulbo_parejo as $$
declare
  v_pair jsonb;
  v_names text[];
begin
  if not public_match_has_keys(p_reading, array['verdict', 'partnerships'])
     or jsonb_typeof(p_reading->'verdict') <> 'string'
     or p_reading->>'verdict' not in ('calcado', 'parejo', 'picante')
     or jsonb_typeof(p_reading->'partnerships') <> 'array'
     or jsonb_array_length(p_reading->'partnerships') <> 2 then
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

revoke execute on function fulbo_parejo.public_match_has_keys(jsonb, text[]) from public, anon, authenticated;
revoke execute on function fulbo_parejo.public_match_valid_name(jsonb, integer) from public, anon, authenticated;
revoke execute on function fulbo_parejo.public_match_valid_player(jsonb) from public, anon, authenticated;
revoke execute on function fulbo_parejo.public_match_valid_lineup(jsonb) from public, anon, authenticated;
revoke execute on function fulbo_parejo.public_match_valid_reading(jsonb, jsonb) from public, anon, authenticated;

create function fulbo_parejo.create_public_match(
  p_roster_id uuid,
  p_venue text,
  p_kickoff_date date,
  p_kickoff_time time,
  p_lineup jsonb,
  p_reading jsonb
)
returns table (token text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_token text := encode(extensions.gen_random_bytes(16), 'hex');
  v_venue text := nullif(btrim(coalesce(p_venue, '')), '');
  v_expires_at timestamptz;
begin
  if not can_write_roster(p_roster_id) then
    raise exception 'Not allowed to share this roster' using errcode = '42501';
  end if;
  if v_venue is not null and char_length(v_venue) > 60 then
    raise exception 'Venue is too long' using errcode = '22023';
  end if;
  if p_kickoff_date is not null and p_kickoff_date not between current_date - 2 and current_date + 60 then
    raise exception 'Match date is out of range' using errcode = '22023';
  end if;
  if not public_match_valid_lineup(p_lineup) or not public_match_valid_reading(p_reading, p_lineup) then
    raise exception 'Invalid public match' using errcode = '22023';
  end if;
  -- Serialise per roster so the rolling limit cannot be raced.
  perform 1 from rosters where id = p_roster_id for update;
  if (select count(*) from public_matches pm
      where pm.roster_id = p_roster_id and pm.created_at > now() - interval '24 hours') >= 30 then
    raise exception 'Too many public links for this roster today' using errcode = '54000';
  end if;
  v_expires_at := least(now() + interval '60 days', greatest(now() + interval '1 day',
    coalesce(p_kickoff_date + interval '8 days', now() + interval '14 days')));
  insert into public_matches (roster_id, token_hash, created_by, expires_at, venue, kickoff_date, kickoff_time, lineup, reading)
  values (p_roster_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), auth.uid(), v_expires_at,
    v_venue, p_kickoff_date, date_trunc('minute', p_kickoff_time)::time(0), p_lineup, p_reading);
  return query select v_token, v_expires_at;
end;
$$;
revoke execute on function fulbo_parejo.create_public_match(uuid, text, date, time, jsonb, jsonb) from public, anon;
grant execute on function fulbo_parejo.create_public_match(uuid, text, date, time, jsonb, jsonb) to authenticated;

-- Managers of the link's roster deactivate it. Unknown tokens and foreign rosters look the same.
create function fulbo_parejo.revoke_public_match(p_token text)
returns boolean
language plpgsql volatile security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_id uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return false; end if;
  select pm.id into v_id from public_matches pm
  where pm.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and can_write_roster(pm.roster_id);
  if v_id is null then return false; end if;
  update public_matches set revoked_at = coalesce(revoked_at, now()) where id = v_id;
  return true;
end;
$$;
revoke execute on function fulbo_parejo.revoke_public_match(text) from public, anon;
grant execute on function fulbo_parejo.revoke_public_match(text) to authenticated;

-- The only read path, open to anonymous visitors: an allow-listed projection, never the row.
create function fulbo_parejo.get_public_match(p_token text)
returns jsonb
language sql stable security definer set search_path = fulbo_parejo, pg_temp as $$
  select jsonb_build_object(
    'venue', pm.venue,
    'kickoffDate', pm.kickoff_date,
    'kickoffTime', to_char(pm.kickoff_time, 'HH24:MI'),
    'lineup', pm.lineup,
    'reading', pm.reading,
    'expiresAt', pm.expires_at)
  from public_matches pm
  where p_token ~ '^[0-9a-f]{32}$'
    and pm.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and pm.revoked_at is null
    and pm.expires_at > now()
$$;
revoke execute on function fulbo_parejo.get_public_match(text) from public;
grant execute on function fulbo_parejo.get_public_match(text) to anon, authenticated;

-- Anonymous visitors need USAGE on the schema to reach get_public_match through PostgREST,
-- which serves only fulbo_parejo. Until now anon had no USAGE, so whatever it could inherit
-- from PUBLIC was unreachable. Close that before opening the schema:
--  * anon keeps no table or sequence privilege (RLS would still hide rows; this is defence in depth);
--  * every function executable through PUBLIC is regranted to authenticated and service_role
--    explicitly and revoked from PUBLIC, so their effective rights do not change while anon
--    loses them; get_public_match is the one function anon may execute;
--  * later migrations keep revoking PUBLIC/anon explicitly, as every migration here does; the CI
--    ledger check (infra/test/migration-runner/ledger-checks.mjs) fails if anon can execute any
--    other fulbo_parejo function or holds any table privilege.
revoke all on all tables in schema fulbo_parejo from anon;
revoke all on all sequences in schema fulbo_parejo from anon;
do $$
declare
  v_function record;
begin
  for v_function in
    select p.oid::regprocedure as signature, p.prokind
    from pg_proc p
    where p.pronamespace = 'fulbo_parejo'::regnamespace
      and p.oid <> 'fulbo_parejo.get_public_match(text)'::regprocedure
      and p.prokind in ('f', 'p')
  loop
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
               where p.oid = v_function.signature and acl.grantee = 0 and acl.privilege_type = 'EXECUTE') then
      execute format('grant execute on %s %s to authenticated, service_role',
        case v_function.prokind when 'p' then 'procedure' else 'function' end, v_function.signature);
      execute format('revoke execute on %s %s from public',
        case v_function.prokind when 'p' then 'procedure' else 'function' end, v_function.signature);
    end if;
    execute format('revoke execute on %s %s from anon',
      case v_function.prokind when 'p' then 'procedure' else 'function' end, v_function.signature);
  end loop;
end $$;
grant usage on schema fulbo_parejo to anon;
