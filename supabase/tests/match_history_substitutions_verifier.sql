-- Run with synthetic PostgreSQL 17, the normalized 25-migration chain, and the infra/test/roster-roles seed.
begin;
set search_path=fulbo_parejo;
insert into players(id,roster_id,name,base_rating,learned_rating,elo_seed,icon,color) values
('30000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000001','Carol',50,50,50,'C','#000000'),
('30000000-0000-0000-0000-000000000006','20000000-0000-0000-0000-000000000001','Dan',50,50,50,'D','#000000');
create temp table before_tables as select tablename from pg_tables where schemaname='fulbo_parejo';
set role authenticated;
set request.jwt.claim.sub='10000000-0000-0000-0000-000000000001';
do $probe$
declare
 m uuid:='40000000-0000-0000-0000-000000000001';
 a uuid:='30000000-0000-0000-0000-000000000001'; b uuid:='30000000-0000-0000-0000-000000000002';
 c uuid:='30000000-0000-0000-0000-000000000005'; d uuid:='30000000-0000-0000-0000-000000000006';
 swaps jsonb; ratings jsonb; snapshot_before text; snapshot_after text; who text;
begin
 swaps:=jsonb_build_array(jsonb_build_object('outgoing_player_id',a,'incoming_player_id',c,'team',1,'ordinal',0),jsonb_build_object('outgoing_player_id',b,'incoming_player_id',d,'team',2,'ordinal',0));
 ratings:=jsonb_build_array(jsonb_build_object('player_id',c,'performance_rating',0),jsonb_build_object('player_id',d,'performance_rating',0));
 select md5((select jsonb_agg(to_jsonb(x) order by player_id)::text from match_participants x)||(select jsonb_agg(to_jsonb(x) order by id)::text from players x)||(select jsonb_agg(to_jsonb(x) order by id)::text from matches x)) into snapshot_before;
 foreach who in array array['10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000004',''] loop
 perform set_config('request.jwt.claim.sub',who,true);
 begin
 perform replace_match_history_players_with_performance(m,'draw',0,ratings,swaps);
 raise exception 'DENIED_ACTOR_ACCEPTED';
 exception when insufficient_privilege then null; end;
 end loop;
 perform set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
 begin
 perform replace_match_history_players_with_performance(m,'draw',0,'[]',swaps);
 raise exception 'INVALID_RATINGS_ACCEPTED';
 exception when raise_exception then if sqlerrm <> 'Las valoraciones no coinciden con los jugadores del partido.' then raise; end if; end;
 select md5((select jsonb_agg(to_jsonb(x) order by player_id)::text from match_participants x)||(select jsonb_agg(to_jsonb(x) order by id)::text from players x)||(select jsonb_agg(to_jsonb(x) order by id)::text from matches x)) into snapshot_after;
 if snapshot_before <> snapshot_after then raise exception 'REJECT_NOT_ATOMIC'; end if;
 perform replace_match_history_players_with_performance(m,'team_one',2,ratings,swaps);
 if (select count(*) from match_participants where match_id=m and ((player_id=c and team=1 and ordinal=0) or (player_id=d and team=2 and ordinal=0)))<>2 then raise exception 'TWO_TEAM_SAVE_FAILED'; end if;
 begin
 perform replace_match_history_players_with_performance(m,'draw',0,ratings,swaps);
 raise exception 'STALE_SWAP_ACCEPTED';
 exception when raise_exception then if sqlerrm <> 'El cambio debe conservar el equipo y elegir un jugador activo fuera del partido.' then raise; end if; end;
 perform manage_match_history_with_performance(m,'team_two',1,ratings);
 if (select outcome from match_results where match_id=m)<>'team_two' then raise exception 'LEGACY_EDIT_FAILED'; end if;
 if (select count(*) from match_participants where match_id=m and player_id in(c,d))<>2 then raise exception 'LEGACY_CHANGED_PARTICIPANTS'; end if;
 if has_function_privilege('anon','replace_match_history_players_with_performance(uuid,text,integer,jsonb,jsonb)','execute') then raise exception 'ANON_EXEC'; end if;
 raise notice 'PASS own probes: both-team save, DT allowed, basic/outsider/null denied, atomic reject, stale reject, legacy edit';
end $probe$;
reset role;
select (select array_agg(tablename order by tablename) from before_tables)=(select array_agg(tablename order by tablename) from pg_tables where schemaname='fulbo_parejo') as table_inventory_unchanged;
rollback;
