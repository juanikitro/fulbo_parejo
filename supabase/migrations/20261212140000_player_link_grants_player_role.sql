-- A linked player account is also a Jugador of its roster: accepting a player link
-- grants the Jugador role (plan matches through the private proposal, no ratings, no
-- saving) when the account has no access yet. It never lowers the owner or a Cuerpo
-- técnico. Unlinking, or deleting the player, takes back only a role the link itself
-- granted; an invitation or a role change by the owner makes the access the owner's
-- decision, so it stays. See docs/plans/2026-12-11-player-card-account-link-design.md.

alter table fulbo_parejo.roster_access
  add column if not exists granted_by_player_link boolean not null default false;
comment on column fulbo_parejo.roster_access.granted_by_player_link is
  'True while this Jugador access exists only because of a player link; unlinking removes it. Cleared by an invitation or a role change.';
-- Clients never write roster_access directly; keep the marker out of reach regardless.
revoke insert, update on fulbo_parejo.roster_access from anon, authenticated;

create or replace function fulbo_parejo.accept_player_link(p_token text)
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
  -- Existing access (any role) is left exactly as it is.
  if not exists (select 1 from rosters where id = v_link.roster_id and owner_id = auth.uid()) then
    insert into roster_access (roster_id, user_id, role, granted_by_player_link)
    values (v_link.roster_id, auth.uid(), 'player', true)
    on conflict (roster_id, user_id) do nothing;
  end if;
  return v_link.player_id;
end;
$$;

-- An accepted invitation owns the access from then on, even if a link created it.
create or replace function fulbo_parejo.accept_roster_invitation(p_token text)
returns uuid
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_invitation fulbo_parejo.roster_invitations;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión para aceptar la invitación.'; end if;

  select * into v_invitation
  from fulbo_parejo.roster_invitations
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and expires_at > now()
  for update;

  if not found then raise exception 'La invitación no es válida o venció.'; end if;

  insert into fulbo_parejo.roster_access (roster_id, user_id, role)
  values (v_invitation.roster_id, auth.uid(), v_invitation.role)
  on conflict (roster_id, user_id) do update set granted_by_player_link = false
    where fulbo_parejo.roster_access.granted_by_player_link;

  update fulbo_parejo.roster_invitations
  set accepted_at = coalesce(accepted_at, now()), accepted_by = coalesce(accepted_by, auth.uid())
  where id = v_invitation.id;

  return v_invitation.roster_id;
end;
$$;

-- A role the owner sets is the owner's decision: the link no longer owns it.
create or replace function fulbo_parejo.update_roster_access_role(p_roster_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$ begin
  if p_role not in ('technical', 'player') or not exists (select 1 from fulbo_parejo.rosters where id = p_roster_id and owner_id = auth.uid()) then raise exception 'Solo la persona propietaria puede cambiar roles.'; end if;
  update fulbo_parejo.roster_access set role = p_role, granted_by_player_link = false where roster_id = p_roster_id and user_id = p_user_id;
  if not found then raise exception 'La persona ya no tiene acceso a este plantel.'; end if;
end; $$;

-- Every way a link ends (unlink by the DT or the player, deleting the player, the
-- roster or the account) goes through this delete, so the granted role ends with it.
create or replace function fulbo_parejo.revoke_player_link_access()
returns trigger
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
begin
  if old.user_id is not null then
    delete from roster_access
    where roster_id = old.roster_id and user_id = old.user_id
      and role = 'player' and granted_by_player_link;
  end if;
  return old;
end;
$$;
revoke all on function fulbo_parejo.revoke_player_link_access() from public, anon, authenticated;
drop trigger if exists player_accounts_revoke_link_access on fulbo_parejo.player_accounts;
create trigger player_accounts_revoke_link_access
  after delete on fulbo_parejo.player_accounts
  for each row execute function fulbo_parejo.revoke_player_link_access();

-- Accounts linked before this migration get the same access.
insert into fulbo_parejo.roster_access (roster_id, user_id, role, granted_by_player_link)
select a.roster_id, a.user_id, 'player', true
from fulbo_parejo.player_accounts a
join fulbo_parejo.rosters r on r.id = a.roster_id
where a.user_id is not null and r.owner_id <> a.user_id
on conflict (roster_id, user_id) do nothing;
