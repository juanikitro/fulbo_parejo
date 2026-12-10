-- Manager policies already cover direct reads and writes. Remove only the wider reads.
drop policy "Roster readers view players" on fulbo_parejo.players;
drop policy "Roster readers view matches" on fulbo_parejo.matches;
drop policy "Roster readers view participants" on fulbo_parejo.match_participants;
drop policy "Roster readers view results" on fulbo_parejo.match_results;
-- These older read policies survived the role migration; permissive RLS policies are ORed.
drop policy "Members view matches" on fulbo_parejo.matches;
drop policy "Members view participants" on fulbo_parejo.match_participants;
drop policy "Members view results" on fulbo_parejo.match_results;

-- Not a PostgREST schema. Its only service grant is the parameterized read below.
create schema match_proposal_private;
revoke all on schema match_proposal_private from public, anon, authenticated;
create role fulbo_match_proposal nologin noinherit;
grant usage on schema match_proposal_private to fulbo_match_proposal;

create function match_proposal_private.roster_role(p_actor_id uuid, p_roster_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when r.owner_id = p_actor_id then 'owner' else a.role end
  from fulbo_parejo.rosters r
  left join fulbo_parejo.roster_access a on a.roster_id = r.id and a.user_id = p_actor_id
  where r.id = p_roster_id
$$;
revoke all on function match_proposal_private.roster_role(uuid, uuid) from public, anon, authenticated;

create function fulbo_parejo.get_roster_role(p_roster_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select match_proposal_private.roster_role(auth.uid(), p_roster_id)
$$;
revoke all on function fulbo_parejo.get_roster_role(uuid) from public, anon, authenticated;
grant execute on function fulbo_parejo.get_roster_role(uuid) to authenticated;

create function fulbo_parejo.proposal_roster_catalog(p_roster_id uuid)
returns table (id uuid, name text, icon text, color text, preferred_position text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.icon, p.color, p.preferred_position
  from fulbo_parejo.players p
  where match_proposal_private.roster_role(auth.uid(), p_roster_id) = 'player'
    and p.roster_id = p_roster_id and p.archived_at is null
  order by p.name, p.id
$$;
revoke all on function fulbo_parejo.proposal_roster_catalog(uuid) from public, anon, authenticated;
grant execute on function fulbo_parejo.proposal_roster_catalog(uuid) to authenticated;

create function match_proposal_private.proposal_inputs(p_actor_id uuid, p_roster_id uuid, p_selected uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  selected_players jsonb;
  selected_history jsonb;
begin
  if match_proposal_private.roster_role(p_actor_id, p_roster_id) is distinct from 'player'
    or coalesce(cardinality(p_selected), 0) not between 2 and 32 then return null; end if;

  select jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'icon', p.icon, 'color', p.color,
    'baseRating', p.base_rating, 'learnedRating', p.learned_rating, 'eloSeed', p.elo_seed,
    'preferredPosition', p.preferred_position, 'secondaryPosition', p.secondary_position
  ) order by p.id) into selected_players
  from fulbo_parejo.players p
  where p.id = any(p_selected) and p.roster_id = p_roster_id and p.archived_at is null;

  -- A duplicate, missing, archived, NULL or foreign ID cannot be silently dropped.
  if coalesce(jsonb_array_length(selected_players), 0) <> cardinality(p_selected) then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object('outcome', history.outcome, 'teams', history.teams)), '[]')
    into selected_history
  from (
    select r.outcome, jsonb_build_array(
      coalesce(jsonb_agg(p.player_id order by p.player_id) filter (where p.team = 1), '[]'),
      coalesce(jsonb_agg(p.player_id order by p.player_id) filter (where p.team = 2), '[]')
    ) as teams
    from fulbo_parejo.match_participants p
    join fulbo_parejo.matches m on m.id = p.match_id
    join fulbo_parejo.match_results r on r.match_id = m.id
    where m.roster_id = p_roster_id and m.status = 'completed' and p.player_id = any(p_selected)
    group by m.id, r.outcome
  ) history;

  return jsonb_build_object('players', selected_players, 'history', selected_history);
end;
$$;
revoke all on function match_proposal_private.proposal_inputs(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function match_proposal_private.proposal_inputs(uuid, uuid, uuid[]) to fulbo_match_proposal;
