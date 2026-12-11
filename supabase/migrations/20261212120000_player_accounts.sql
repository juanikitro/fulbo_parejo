-- Cuenta vinculada: a DT (Propietario or Cuerpo técnico) links a Jugador of the
-- roster to a Google account with a one-player link. The linked account reads
-- only its own player, through the RPCs below. Linking never grants Acceso al
-- Plantel. See docs/plans/2026-12-11-player-card-account-link-design.md (T2).

create table fulbo_parejo.player_accounts (
  player_id uuid primary key references fulbo_parejo.players(id) on delete cascade,
  roster_id uuid not null references fulbo_parejo.rosters(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  invite_token_hash text unique,
  invite_expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  linked_at timestamptz,
  constraint player_accounts_link_state check ((user_id is null) = (linked_at is null)),
  constraint player_accounts_pending_has_token check (user_id is not null or (invite_token_hash is not null and invite_expires_at is not null)),
  constraint player_accounts_one_player_per_account unique (roster_id, user_id)
);
create index player_accounts_user_idx on fulbo_parejo.player_accounts(user_id);
comment on table fulbo_parejo.player_accounts is
  'Account linked to a roster player (user_id set) or a pending one-player link (user_id NULL, token hash and expiry set). Clients never read it directly; only the SECURITY DEFINER RPCs do.';
alter table fulbo_parejo.player_accounts enable row level security;
revoke all on fulbo_parejo.player_accounts from public, anon, authenticated;

-- DT: create (or replace a pending) link for one player. Valid for 3 days, like roster invitations.
create function fulbo_parejo.create_player_link(p_player_id uuid)
returns table (token text, expires_at timestamptz)
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_player players;
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_expires_at timestamptz := now() + interval '3 days';
begin
  select * into v_player from players where id = p_player_id;
  if auth.uid() is null or not found or not can_write_roster(v_player.roster_id) then
    raise exception 'Jugador no encontrado o sin permiso.' using errcode = '42501';
  end if;
  if v_player.archived_at is not null then raise exception 'No se puede vincular un jugador archivado.'; end if;
  perform 1 from player_accounts where player_id = p_player_id for update;
  if exists (select 1 from player_accounts where player_id = p_player_id and user_id is not null) then
    raise exception 'Este jugador ya tiene una cuenta vinculada. Desvinculala para generar otro enlace.';
  end if;
  insert into player_accounts (player_id, roster_id, invite_token_hash, invite_expires_at, created_by)
  values (p_player_id, v_player.roster_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), v_expires_at, auth.uid())
  on conflict (player_id) do update set
    invite_token_hash = excluded.invite_token_hash, invite_expires_at = excluded.invite_expires_at,
    created_by = excluded.created_by, created_at = now();
  return query select v_token, v_expires_at;
end;
$$;

-- Player: link the signed-in account. Reopening an accepted link is idempotent.
create function fulbo_parejo.accept_player_link(p_token text)
returns uuid
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_link player_accounts;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión para vincular tu ficha.' using errcode = '42501'; end if;
  select * into v_link from player_accounts
  where invite_token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
  for update;
  if not found then raise exception 'El enlace de la ficha no es válido o ya fue reemplazado.'; end if;
  if v_link.user_id = auth.uid() then return v_link.player_id; end if;
  if v_link.user_id is not null then raise exception 'Este enlace ya fue usado por otra cuenta.'; end if;
  if v_link.invite_expires_at <= now() then raise exception 'El enlace de la ficha venció. Pedile uno nuevo a tu DT.'; end if;
  if exists (select 1 from player_accounts where roster_id = v_link.roster_id and user_id = auth.uid()) then
    raise exception 'Tu cuenta ya está vinculada a otro jugador de este plantel.';
  end if;
  update player_accounts set user_id = auth.uid(), linked_at = now() where player_id = v_link.player_id;
  return v_link.player_id;
end;
$$;

-- DT or the linked account itself: remove the link (or a pending one).
create function fulbo_parejo.unlink_player_account(p_player_id uuid)
returns void
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_link player_accounts;
begin
  select * into v_link from player_accounts where player_id = p_player_id for update;
  -- A pending link has user_id NULL: compare with IS NOT DISTINCT FROM so NULL never passes.
  if auth.uid() is null or (found and not (coalesce(can_write_roster(v_link.roster_id), false) or v_link.user_id is not distinct from auth.uid()))
     or (not found and not exists (select 1 from players p where p.id = p_player_id and can_write_roster(p.roster_id))) then
    raise exception 'Jugador no encontrado o sin permiso.' using errcode = '42501';
  end if;
  if not found then raise exception 'Este jugador no tiene una cuenta vinculada.'; end if;
  delete from player_accounts where player_id = p_player_id;
end;
$$;

-- DT: link status of every player of the roster that has one.
create function fulbo_parejo.list_player_accounts(p_roster_id uuid)
returns table (player_id uuid, status text, display_name text, invite_expires_at timestamptz)
language plpgsql stable security definer set search_path = fulbo_parejo, pg_temp as $$
begin
  if auth.uid() is null or not can_write_roster(p_roster_id) then
    raise exception 'Plantel no encontrado o sin permiso.' using errcode = '42501';
  end if;
  return query
  select a.player_id,
    case when a.user_id is null then 'pending' else 'linked' end,
    case when a.user_id is null then null else coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), ''), 'Sin nombre visible') end,
    case when a.user_id is null then a.invite_expires_at end
  from player_accounts a left join auth.users u on u.id = a.user_id
  where a.roster_id = p_roster_id
  order by a.player_id;
end;
$$;

-- Player: the players linked to the signed-in account.
create function fulbo_parejo.list_my_players()
returns table (player_id uuid, roster_id uuid, roster_name text, player_name text, icon text, color text)
language sql stable security definer set search_path = fulbo_parejo, pg_temp as $$
  select p.id, r.id, coalesce(nullif(trim(r.name), ''), 'Plantel'), p.name, p.icon, p.color
  from player_accounts a join players p on p.id = a.player_id join rosters r on r.id = a.roster_id
  where auth.uid() is not null and a.user_id = auth.uid()
  order by r.name, p.name, p.id;
$$;

-- Player: own profile, level band and completed matches. The level is the lower
-- bound of its band (1, 40, 50 ... 90), never the rating; the evolution is the
-- rating after each match rescaled to 0-100 between its own min and max, so only
-- the shape is returned. No sigma and no offset (offsets carry the DT's votes).
-- Other people appear only with name and visual identity.
create function fulbo_parejo.get_my_player_card(p_player_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_player players;
  v_roster_name text;
  v_matches jsonb;
  v_min numeric;
  v_max numeric;
  v_evolution jsonb;
begin
  select p.* into v_player from players p join player_accounts a on a.player_id = p.id
  where p.id = p_player_id and auth.uid() is not null and a.user_id = auth.uid();
  if not found then raise exception 'No tenés acceso a esta ficha.' using errcode = '42501'; end if;
  select coalesce(nullif(trim(name), ''), 'Plantel') into v_roster_name from rosters where id = v_player.roster_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id,
      'createdAt', m.created_at,
      'result', case when r.outcome = 'draw' then 'draw'
                     when (r.outcome = 'team_one') = (me.team = 1) then 'win' else 'loss' end,
      'goalDifference', r.goal_difference,
      'goals', me.goals,
      'teammates', (
        select coalesce(jsonb_agg(x.person order by x.guest, x.ord), '[]') from (
          select jsonb_build_object('id', o.id, 'name', o.name, 'icon', o.icon, 'color', o.color) as person, false as guest, mp.ordinal as ord
          from match_participants mp join players o on o.id = mp.player_id
          where mp.match_id = m.id and mp.team = me.team and mp.player_id <> me.player_id
          union all
          select jsonb_build_object('name', g.name, 'guest', true), true, g.ordinal
          from match_guests g where g.match_id = m.id and g.team = me.team) x),
      'opponents', (
        select coalesce(jsonb_agg(x.person order by x.guest, x.ord), '[]') from (
          select jsonb_build_object('id', o.id, 'name', o.name, 'icon', o.icon, 'color', o.color) as person, false as guest, mp.ordinal as ord
          from match_participants mp join players o on o.id = mp.player_id
          where mp.match_id = m.id and mp.team <> me.team
          union all
          select jsonb_build_object('name', g.name, 'guest', true), true, g.ordinal
          from match_guests g where g.match_id = m.id and g.team is not null and g.team <> me.team) x)
    ) order by coalesce(m.rating_order, 0), m.created_at, m.id), '[]')
  into v_matches
  from match_participants me
  join matches m on m.id = me.match_id
  join match_results r on r.match_id = m.id
  where me.player_id = v_player.id and m.roster_id = v_player.roster_id and m.status = 'completed';

  select min(me.rating_after), max(me.rating_after) into v_min, v_max
  from match_participants me join matches m on m.id = me.match_id join match_results r on r.match_id = m.id
  where me.player_id = v_player.id and m.roster_id = v_player.roster_id and m.status = 'completed' and me.rating_after is not null;
  select coalesce(jsonb_agg(case when v_max = v_min then 50 else round((me.rating_after - v_min) / (v_max - v_min) * 100)::int end
      order by coalesce(m.rating_order, 0), m.created_at, m.id), '[]')
  into v_evolution
  from match_participants me join matches m on m.id = me.match_id join match_results r on r.match_id = m.id
  where me.player_id = v_player.id and m.roster_id = v_player.roster_id and m.status = 'completed' and me.rating_after is not null;

  return jsonb_build_object(
    'player', jsonb_build_object(
      'id', v_player.id, 'name', v_player.name, 'icon', v_player.icon, 'color', v_player.color,
      'preferredPosition', v_player.preferred_position, 'secondaryPosition', v_player.secondary_position,
      'levelBandFrom', case when v_player.learned_rating < 40 then 1
                            else least(90, floor(v_player.learned_rating / 10) * 10)::int end,
      'archived', v_player.archived_at is not null),
    'rosterName', v_roster_name,
    'matches', v_matches,
    'evolution', v_evolution);
end;
$$;

revoke execute on function fulbo_parejo.create_player_link(uuid), fulbo_parejo.accept_player_link(text),
  fulbo_parejo.unlink_player_account(uuid), fulbo_parejo.list_player_accounts(uuid),
  fulbo_parejo.list_my_players(), fulbo_parejo.get_my_player_card(uuid) from public, anon;
grant execute on function fulbo_parejo.create_player_link(uuid), fulbo_parejo.accept_player_link(text),
  fulbo_parejo.unlink_player_account(uuid), fulbo_parejo.list_player_accounts(uuid),
  fulbo_parejo.list_my_players(), fulbo_parejo.get_my_player_card(uuid) to authenticated;
