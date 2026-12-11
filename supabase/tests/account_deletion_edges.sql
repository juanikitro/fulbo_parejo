-- Apply the production migration chain to an isolated database before running this file.
-- Account deletion edge cases found by the independent verifier: successor ties, owner also
-- listed in its own roster, archived players, guest matches, preferences, invitations, admin row,
-- grants on the private successor helper and bystander rosters. Fixture writes roll back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, raw_user_meta_data) values
 ('ee000000-0000-4000-8000-000000000001','{"full_name":"Leaver"}'),
 ('ee000000-0000-4000-8000-000000000002','{"full_name":"TechA"}'),
 ('ee000000-0000-4000-8000-000000000003','{"full_name":"TechB"}'),
 ('ee000000-0000-4000-8000-000000000004','{"full_name":"Bystander"}');
insert into fulbo_parejo.rosters (id, owner_id, name) values
 ('ee000000-0000-4000-9000-00000000000a','ee000000-0000-4000-8000-000000000001','Tie'),
 ('ee000000-0000-4000-9000-00000000000b','ee000000-0000-4000-8000-000000000001','OwnerListed'),
 ('ee000000-0000-4000-9000-00000000000c','ee000000-0000-4000-8000-000000000004','Bystander roster');
-- tie on created_at: lowest user_id wins (TechA=...02)
insert into fulbo_parejo.roster_access (roster_id,user_id,role,created_at) values
 ('ee000000-0000-4000-9000-00000000000a','ee000000-0000-4000-8000-000000000003','technical','2026-01-01'),
 ('ee000000-0000-4000-9000-00000000000a','ee000000-0000-4000-8000-000000000002','technical','2026-01-01'),
 -- owner also listed in own roster, only member is a player -> delete
 ('ee000000-0000-4000-9000-00000000000b','ee000000-0000-4000-8000-000000000001','technical','2026-01-01'),
 ('ee000000-0000-4000-9000-00000000000b','ee000000-0000-4000-8000-000000000002','player','2026-01-01'),
 ('ee000000-0000-4000-9000-00000000000c','ee000000-0000-4000-8000-000000000001','player','2026-01-01');
-- players incl. archived, in roster B with a guest match + rating events
insert into fulbo_parejo.players (id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color, archived_at)
select ('ee000000-0000-4000-a000-00000000000'||n)::uuid,'ee000000-0000-4000-9000-00000000000b','P'||n,50,50,50,'P','#000000', case when n=4 then now() end from generate_series(1,4) n;
insert into fulbo_parejo.roster_preferences values ('ee000000-0000-4000-8000-000000000004','ee000000-0000-4000-9000-00000000000b',now());
insert into fulbo_parejo.roster_invitations (roster_id,token_hash,expires_at,created_by,accepted_by,accepted_at) values
 ('ee000000-0000-4000-9000-00000000000a','h1',now()+interval '1 day','ee000000-0000-4000-8000-000000000001',null,null),
 ('ee000000-0000-4000-9000-00000000000c','h2',now()+interval '1 day','ee000000-0000-4000-8000-000000000004','ee000000-0000-4000-8000-000000000001',now());
insert into fulbo_parejo.admin_users (user_id, role) values ('ee000000-0000-4000-8000-000000000001','superadmin');
set local role authenticated;
select set_config('request.jwt.claim.sub','ee000000-0000-4000-8000-000000000001',true);
do $m$ begin
 perform fulbo_parejo.record_match_with_guests('ee000000-0000-4000-9000-00000000000b',
  '["ee000000-0000-4000-a000-000000000001","ee000000-0000-4000-a000-000000000003"]'::jsonb,'["ee000000-0000-4000-a000-000000000002"]'::jsonb,null,'team_one',1,
  '[{"player_id":"ee000000-0000-4000-a000-000000000001","performance_rating":0},{"player_id":"ee000000-0000-4000-a000-000000000002","performance_rating":0},{"player_id":"ee000000-0000-4000-a000-000000000003","performance_rating":0}]'::jsonb,
  '[{"name":"Guest","team":2,"goals":0}]'::jsonb);
end $m$;
-- authz probes
reset role; set local role authenticated;
do $a$ begin
 begin perform fulbo_parejo.account_roster_successor('ee000000-0000-4000-9000-00000000000a','ee000000-0000-4000-8000-000000000001'); raise exception 'authenticated ran successor';
 exception when insufficient_privilege then null; end;
end $a$;
reset role; set local role anon;
do $a$ begin
 begin perform fulbo_parejo.delete_my_account('BORRAR'); raise exception 'anon ran delete';
 exception when insufficient_privilege then null; end;
 begin perform * from fulbo_parejo.account_deletion_preview(); raise exception 'anon ran preview';
 exception when insufficient_privilege then null; end;
end $a$;
reset role; set local role authenticated;
select set_config('request.jwt.claim.sub','ee000000-0000-4000-8000-000000000001',true);
select fulbo_parejo.delete_my_account('BORRAR');
reset role;
do $c$ declare r text; begin
 if exists (select 1 from auth.users where id='ee000000-0000-4000-8000-000000000001') then raise exception 'user remains'; end if;
 if (select owner_id from fulbo_parejo.rosters where id='ee000000-0000-4000-9000-00000000000a') <> 'ee000000-0000-4000-8000-000000000002' then raise exception 'tie: wrong successor'; end if;
 if exists (select 1 from fulbo_parejo.rosters where id='ee000000-0000-4000-9000-00000000000b') then raise exception 'B remains'; end if;
 if exists (select 1 from fulbo_parejo.players where roster_id='ee000000-0000-4000-9000-00000000000b') then raise exception 'players remain'; end if;
 if exists (select 1 from fulbo_parejo.match_guests) then raise exception 'guests remain'; end if;
 if exists (select 1 from fulbo_parejo.player_rating_events where roster_id='ee000000-0000-4000-9000-00000000000b') or exists (select 1 from fulbo_parejo.roster_rating_state where roster_id='ee000000-0000-4000-9000-00000000000b') then raise exception 'rating rows remain'; end if;
 if exists (select 1 from fulbo_parejo.roster_preferences where user_id='ee000000-0000-4000-8000-000000000004') then raise exception 'dangling preference'; end if;
 if exists (select 1 from fulbo_parejo.admin_users where user_id='ee000000-0000-4000-8000-000000000001') then raise exception 'admin row'; end if;
 if (select accepted_by from fulbo_parejo.roster_invitations where token_hash='h2') is not null then raise exception 'accepted_by remains'; end if;
 if exists (select 1 from fulbo_parejo.roster_invitations where created_by='ee000000-0000-4000-8000-000000000001') then raise exception 'invitation remains'; end if;
 if exists (select 1 from fulbo_parejo.roster_access where user_id='ee000000-0000-4000-8000-000000000001') then raise exception 'access remains'; end if;
 if not exists (select 1 from fulbo_parejo.rosters where id='ee000000-0000-4000-9000-00000000000c') then raise exception 'bystander roster gone'; end if;
end $c$;
rollback;
\echo 'account_deletion_edges.sql: all checks passed'
