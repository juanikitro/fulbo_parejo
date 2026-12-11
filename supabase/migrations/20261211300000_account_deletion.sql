-- Account deletion, required to publish on Google Play.
-- A roster the user owns passes to its oldest technical member; when nobody
-- else manages it, it is deleted with its data. Access to other rosters is
-- removed. Finally the auth user is deleted, which cascades everything that
-- references it (sessions, roster access, preferences, invitations).
-- Runs as the migration owner (postgres), which may delete from auth.users.

-- Oldest technical member other than the leaving user, or null.
create function fulbo_parejo.account_roster_successor(p_roster_id uuid, p_user_id uuid)
returns uuid
language sql stable security definer set search_path = fulbo_parejo as $$
  select user_id from fulbo_parejo.roster_access
  where roster_id = p_roster_id and role = 'technical' and user_id <> p_user_id
  order by created_at, user_id
  limit 1
$$;
revoke execute on function fulbo_parejo.account_roster_successor(uuid, uuid) from public, anon, authenticated;

create function fulbo_parejo.account_deletion_preview()
returns table (roster_id uuid, roster_name text, outcome text, new_owner_name text)
language sql stable security definer set search_path = fulbo_parejo as $$
  select roster.id, roster.name,
    case when successor.user_id is null then 'delete' else 'transfer' end,
    case when successor.user_id is null then null else coalesce(
      nullif(trim(successor_user.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(successor_user.raw_user_meta_data ->> 'name'), ''),
      'Sin nombre visible') end
  from fulbo_parejo.rosters as roster
  cross join lateral (select fulbo_parejo.account_roster_successor(roster.id, auth.uid()) as user_id) as successor
  left join auth.users as successor_user on successor_user.id = successor.user_id
  where auth.uid() is not null and roster.owner_id = auth.uid()
  union all
  select roster.id, roster.name, 'leave', null
  from fulbo_parejo.roster_access as access
  join fulbo_parejo.rosters as roster on roster.id = access.roster_id
  where auth.uid() is not null and access.user_id = auth.uid() and roster.owner_id <> auth.uid()
$$;

create function fulbo_parejo.delete_my_account(p_confirmation text)
returns void
language plpgsql security definer set search_path = fulbo_parejo as $$
declare
  v_user uuid := auth.uid();
  v_roster record;
  v_successor uuid;
begin
  if v_user is null then raise exception 'Tenés que iniciar sesión para borrar tu cuenta.'; end if;
  if p_confirmation is distinct from 'BORRAR' then raise exception 'Confirmación inválida: escribí BORRAR.'; end if;

  for v_roster in
    select id from fulbo_parejo.rosters where owner_id = v_user order by id for update
  loop
    v_successor := fulbo_parejo.account_roster_successor(v_roster.id, v_user);
    if v_successor is null then
      delete from fulbo_parejo.match_participant_elo_backup
        where player_id in (select id from fulbo_parejo.players where roster_id = v_roster.id);
      delete from fulbo_parejo.player_elo_backup where roster_id = v_roster.id;
      -- Matches go first: match participants restrict player deletes.
      delete from fulbo_parejo.matches where roster_id = v_roster.id;
      delete from fulbo_parejo.rosters where id = v_roster.id;
    else
      update fulbo_parejo.rosters set owner_id = v_successor where id = v_roster.id;
      delete from fulbo_parejo.roster_access where roster_id = v_roster.id and user_id = v_successor;
    end if;
  end loop;

  delete from fulbo_parejo.roster_access where user_id = v_user;
  delete from auth.users where id = v_user;
exception when foreign_key_violation then
  -- A roster member deleted their own account at the same time; nothing was changed.
  raise exception 'Otra persona de tus planteles cambió algo al mismo tiempo. Intentá de nuevo.';
end;
$$;

revoke execute on function fulbo_parejo.account_deletion_preview(), fulbo_parejo.delete_my_account(text) from public, anon;
grant execute on function fulbo_parejo.account_deletion_preview(), fulbo_parejo.delete_my_account(text) to authenticated;
