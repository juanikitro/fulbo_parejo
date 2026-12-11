-- Run after the isolated roster-role bootstrap, migration chain and seed.
begin;
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color)
values ('30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', 'Available', 6, 6, 6, 'C', '#000000');
update fulbo_parejo.matches set unassigned_player_id = '30000000-0000-0000-0000-000000000005'
where id = '40000000-0000-0000-0000-000000000001';
update fulbo_parejo.match_participants set performance_rating = case when team = 1 then 1 else -1 end,
  goals = case when team = 1 then 3 else 0 end, rating_offset = case when team = 1 then 0.2 else -0.2 end
where match_id = '40000000-0000-0000-0000-000000000001';
update fulbo_parejo.players set learned_rating = case when id = '30000000-0000-0000-0000-000000000001' then 6.2 else 6.8 end
where id in ('30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002');
set local search_path = fulbo_parejo;
set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
do $test$
declare
  v_match_id constant uuid := '40000000-0000-0000-0000-000000000001';
  ada constant uuid := '30000000-0000-0000-0000-000000000001';
  bea constant uuid := '30000000-0000-0000-0000-000000000002';
  archived constant uuid := '30000000-0000-0000-0000-000000000003';
  other_roster constant uuid := '30000000-0000-0000-0000-000000000004';
  available constant uuid := '30000000-0000-0000-0000-000000000005';
  ratings jsonb := jsonb_build_array(
    jsonb_build_object('player_id', available, 'performance_rating', 0),
    jsonb_build_object('player_id', bea, 'performance_rating', -1)
  );
  changes jsonb := jsonb_build_array(jsonb_build_object(
    'outgoing_player_id', ada, 'incoming_player_id', available, 'team', 1, 'ordinal', 0
  ));
  old_rating numeric;
begin
  if has_function_privilege('anon', 'fulbo_parejo.replace_match_history_players_with_performance(uuid,text,integer,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'Anonymous caller can execute substitution RPC';
  end if;
  perform set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', true);
  begin
    perform replace_match_history_players_with_performance(v_match_id, 'team_one', null, ratings, changes);
    raise exception 'Roster player was allowed to edit history';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

  foreach old_rating in array array[0.0, 1.0] loop
    begin
      perform replace_match_history_players_with_performance(v_match_id, 'team_one', null, ratings,
        jsonb_build_array(jsonb_build_object('outgoing_player_id', ada, 'incoming_player_id',
          case when old_rating = 0 then other_roster else archived end, 'team', 1, 'ordinal', 0)));
      raise exception 'Cross-roster or archived replacement was accepted';
    exception when raise_exception then
      if sqlerrm not like 'El cambio debe conservar el equipo%' then raise; end if;
    end;
  end loop;
  begin
    perform replace_match_history_players_with_performance(v_match_id, 'team_one', null, ratings,
      jsonb_build_array(
        jsonb_build_object('outgoing_player_id', ada, 'incoming_player_id', available, 'team', 1, 'ordinal', 0),
        jsonb_build_object('outgoing_player_id', bea, 'incoming_player_id', available, 'team', 2, 'ordinal', 0)));
    raise exception 'Duplicate incoming across teams was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Los cambios deben tener jugadores y espacios únicos.' then raise; end if;
  end;  begin
    perform replace_match_history_players_with_performance(v_match_id, 'team_one', null, ratings,
      changes || changes);
    raise exception 'Duplicate outgoing and incoming were accepted';
  exception when raise_exception then
    if sqlerrm <> 'Los cambios deben tener jugadores y espacios únicos.' then raise; end if;
  end;
  begin
    perform replace_match_history_players_with_performance(v_match_id, 'team_one', null, ratings,
      jsonb_build_array(jsonb_build_object('outgoing_player_id', ada, 'incoming_player_id', available, 'team', 2, 'ordinal', 0)));
    raise exception 'Wrong-side slot was accepted';
  exception when raise_exception then
    if sqlerrm not like 'El cambio debe conservar el equipo%' then raise; end if;
  end;
  begin
    perform replace_match_history_players_with_performance(v_match_id, 'team_one', null, ratings,
      jsonb_build_array(jsonb_build_object('outgoing_player_id', ada, 'incoming_player_id', ada, 'team', 1, 'ordinal', 0)));
    raise exception 'Participant was accepted as incoming';
  exception when raise_exception then
    if sqlerrm not like 'El cambio debe conservar el equipo%' then raise; end if;
  end;

  -- A downstream rating validation failure must roll back every participant and bench write.
  begin
    perform replace_match_history_players_with_performance(v_match_id, 'team_one', null,
      jsonb_build_array(jsonb_build_object('player_id', ada, 'performance_rating', 1),
        jsonb_build_object('player_id', bea, 'performance_rating', -1)), changes);
    raise exception 'Invalid final ratings were accepted';
  exception when raise_exception then
    if sqlerrm <> 'Las valoraciones no coinciden con los jugadores del partido.' then raise; end if;
  end;
  if not exists (select from match_participants where match_id = v_match_id and player_id = ada and team = 1 and ordinal = 0 and goals = 3 and performance_rating = 1)
     or exists (select from match_participants where match_id = v_match_id and player_id = available)
     or (select unassigned_player_id from matches where id = v_match_id) is distinct from available then
    raise exception 'A failed substitution edit must be atomic';
  end if;
  perform replace_match_history_players_with_performance(v_match_id, 'team_two', 0, ratings, changes);
  if not exists (select from match_participants where match_id = v_match_id and player_id = available and team = 1 and ordinal = 0 and goals is null and performance_rating = 0)
     or not exists (select from match_participants where match_id = v_match_id and player_id = bea and team = 2 and ordinal = 0 and goals = 0 and performance_rating = -1)
     or exists (select from match_participants where match_id = v_match_id and player_id = ada)
     or (select unassigned_player_id from matches where id = v_match_id) is distinct from ada
     or (select outcome from match_results where match_id = v_match_id) <> 'team_two'
     or (select goal_difference from match_results where match_id = v_match_id) <> 0 then
    raise exception 'Substitution must preserve slots and existing data while moving the unassigned lane';
  end if;
  if (select learned_rating from players where id = ada) <> (select base_rating from players where id = ada)
     or (select rating_after from match_participants where match_id = v_match_id and player_id = available) is null
     or (select learned_rating from players where id = available) <> 6 + (select rating_offset from match_participants where match_id = v_match_id and player_id = available) then
    raise exception 'Substitution did not replay ratings across the timeline';
  end if;

  -- Replacing with the player now in the unassigned lane restores the earlier slot.
  perform replace_match_history_players_with_performance(v_match_id, 'team_one', 0,
    jsonb_build_array(jsonb_build_object('player_id', ada, 'performance_rating', 0),
      jsonb_build_object('player_id', bea, 'performance_rating', -1)),
    jsonb_build_array(jsonb_build_object('outgoing_player_id', available, 'incoming_player_id', ada, 'team', 1, 'ordinal', 0)));
  if not exists (select from match_participants where match_id = v_match_id and player_id = ada and team = 1 and ordinal = 0)
     or (select unassigned_player_id from matches where id = v_match_id) is distinct from available then
    raise exception 'A former player must be restorable to the same slot while replacing the unassigned lane';
  end if;

  -- Old clients continue to edit through their original RPC with goals unchanged.
  perform manage_match_history_with_performance(v_match_id, 'team_two', null,
    jsonb_build_array(jsonb_build_object('player_id', ada, 'performance_rating', 0),
      jsonb_build_object('player_id', bea, 'performance_rating', -1)));
  if (select outcome from match_results where match_id = v_match_id) <> 'team_two' then raise exception 'Legacy edit RPC changed behavior'; end if;
end;
$test$;
rollback;
