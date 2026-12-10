-- Additive, opt-in historical player replacements. No existing records are
-- rewritten; clients without substitutions keep using the legacy edit RPC.
create function fulbo_parejo.replace_match_history_players_with_performance(
  p_match_id uuid,
  p_outcome text,
  p_goal_difference integer,
  p_performance_ratings jsonb,
  p_substitutions jsonb
)
returns void language plpgsql security definer set search_path = fulbo_parejo as $$
declare
  v_roster_id uuid;
  v_unassigned_id uuid;
  v_swap_count integer;
  v_distinct_outgoing integer;
  v_distinct_incoming integer;
  v_distinct_slot_count integer;
  v_valid boolean;
  v_player record;
begin
  select roster_id into v_roster_id from matches where id = p_match_id;
  if v_roster_id is null or auth.uid() is null or not can_write_roster(v_roster_id) then
    raise exception 'Partido no encontrado o sin permiso.' using errcode = '42501';
  end if;
  perform lock_rating_timeline(v_roster_id);
  if not can_write_roster(v_roster_id) then
    raise exception 'Partido no encontrado o sin permiso.' using errcode = '42501';
  end if;
  -- Re-read the match after taking the same roster timeline lock as result edits.
  select unassigned_player_id into v_unassigned_id from matches where id = p_match_id for update;
  if not found or not can_write_roster(v_roster_id) then raise exception 'Partido no encontrado o sin permiso.'; end if;
  if p_substitutions is null or jsonb_typeof(p_substitutions) <> 'array'
     or jsonb_array_length(p_substitutions) = 0 then
    raise exception 'Se requiere al menos un cambio de jugador.';
  end if;

  with supplied as (
    select (item->>'outgoing_player_id')::uuid outgoing_id,
           (item->>'incoming_player_id')::uuid incoming_id,
           (item->>'team')::smallint team, (item->>'ordinal')::integer ordinal
    from jsonb_array_elements(p_substitutions) input(item)
  ) select count(*), count(distinct outgoing_id), count(distinct incoming_id),
      count(distinct (team, ordinal)),
      coalesce(bool_and(outgoing_id is not null and incoming_id is not null and team in (1,2) and ordinal >= 0), false)
    into v_swap_count, v_distinct_outgoing, v_distinct_incoming, v_distinct_slot_count, v_valid from supplied;
  if v_swap_count = 0 or v_swap_count <> v_distinct_outgoing or v_swap_count <> v_distinct_incoming
     or v_swap_count <> v_distinct_slot_count or not v_valid then
    raise exception 'Los cambios deben tener jugadores y espacios únicos.';
  end if;

  -- Lock the requested active candidates in stable order so archive changes
  -- cannot race validation, and serialize their IDs across team slots.
  for v_player in select p.id from players p
    where p.roster_id = v_roster_id and p.id in (
      select (item->>'incoming_player_id')::uuid from jsonb_array_elements(p_substitutions) input(item)
    ) order by p.id for update
  loop null; end loop;

  if exists (
    with supplied as (
      select (item->>'outgoing_player_id')::uuid outgoing_id,
             (item->>'incoming_player_id')::uuid incoming_id,
             (item->>'team')::smallint team, (item->>'ordinal')::integer ordinal
      from jsonb_array_elements(p_substitutions) input(item)
    ) select from supplied s
    where not exists (
      select from match_participants mp where mp.match_id = p_match_id
        and mp.player_id = s.outgoing_id and mp.team = s.team and mp.ordinal = s.ordinal
    ) or not exists (
      select from players p where p.id = s.incoming_id and p.roster_id = v_roster_id and p.archived_at is null
    ) or exists (
      select from match_participants mp where mp.match_id = p_match_id and mp.player_id = s.incoming_id
    )
  ) then raise exception 'El cambio debe conservar el equipo y elegir un jugador activo fuera del partido.'; end if;

  update match_participants mp set player_id = s.incoming_id, performance_rating = 0, goals = null
  from (
    select (item->>'outgoing_player_id')::uuid outgoing_id,
           (item->>'incoming_player_id')::uuid incoming_id,
           (item->>'team')::smallint team, (item->>'ordinal')::integer ordinal
    from jsonb_array_elements(p_substitutions) input(item)
  ) s where mp.match_id = p_match_id and mp.player_id = s.outgoing_id and mp.team = s.team and mp.ordinal = s.ordinal;

  if exists (select from jsonb_array_elements(p_substitutions) item
    where (item->>'incoming_player_id')::uuid = v_unassigned_id) then
    update matches set unassigned_player_id = (
      select (item->>'outgoing_player_id')::uuid from jsonb_array_elements(p_substitutions) item
      where (item->>'incoming_player_id')::uuid = v_unassigned_id limit 1
    ) where id = p_match_id;
  end if;

  -- Reuse the existing participant validator and rating replay exactly once.
  perform manage_match_history_with_performance(p_match_id, p_outcome, p_goal_difference, p_performance_ratings);
end;
$$;
revoke execute on function fulbo_parejo.replace_match_history_players_with_performance(uuid, text, integer, jsonb, jsonb) from public, anon;
grant execute on function fulbo_parejo.replace_match_history_players_with_performance(uuid, text, integer, jsonb, jsonb) to authenticated;
