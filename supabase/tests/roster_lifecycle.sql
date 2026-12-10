-- Run as the database owner in an isolated migrated database; fixture writes roll back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id) values
  ('e1b00000-0000-4000-8000-000000000001'),
  ('e1b00000-0000-4000-8000-000000000002'),
  ('e1b00000-0000-4000-8000-000000000003'),
  ('e1b00000-0000-4000-8000-000000000004');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'e1b00000-0000-4000-8000-000000000001', true);
insert into fulbo_parejo.rosters (id, owner_id, name) values
  ('e1b00000-0000-4000-9000-000000000001', auth.uid(), 'First roster'),
  ('e1b00000-0000-4000-9000-000000000002', auth.uid(), repeat('a', 40));

do $$
begin
  update fulbo_parejo.rosters set name = 'FC' where id = 'e1b00000-0000-4000-9000-000000000001';
  if not found then raise exception 'Owner could not rename the first roster'; end if;
  begin
    update fulbo_parejo.rosters set name = ' x ' where id = 'e1b00000-0000-4000-9000-000000000001';
    raise exception 'The roster name constraint accepted a trimmed one-character name';
  exception when check_violation then null; end;
  begin
    insert into fulbo_parejo.rosters (owner_id, name) values (auth.uid(), repeat('x', 41));
    raise exception 'The roster name constraint accepted a 41-character name';
  exception when check_violation then null; end;
  begin
    insert into fulbo_parejo.rosters (owner_id, name) values ('e1b00000-0000-4000-8000-000000000002', 'Spoofed owner');
    raise exception 'Authenticated account inserted a roster for another owner';
  exception when insufficient_privilege then null; end;
end;
$$;

reset role;
insert into fulbo_parejo.roster_access (roster_id, user_id, role) values
  ('e1b00000-0000-4000-9000-000000000001', 'e1b00000-0000-4000-8000-000000000002', 'technical'),
  ('e1b00000-0000-4000-9000-000000000001', 'e1b00000-0000-4000-8000-000000000003', 'player');
set local role authenticated;

do $$
declare
  account uuid;
  shared constant uuid := 'e1b00000-0000-4000-9000-000000000001';
  private constant uuid := 'e1b00000-0000-4000-9000-000000000002';
begin
  foreach account in array array['e1b00000-0000-4000-8000-000000000002'::uuid, 'e1b00000-0000-4000-8000-000000000003'::uuid] loop
    perform set_config('request.jwt.claim.sub', account::text, true);
    if not exists (select 1 from fulbo_parejo.rosters where id = shared and name = 'FC') then
      raise exception 'Shared roster or owner rename not visible to member';
    end if;
    update fulbo_parejo.rosters set name = 'Unauthorized' where id = shared;
    if found then raise exception 'A non-owner renamed a shared roster'; end if;
    insert into fulbo_parejo.roster_preferences (user_id, active_roster_id) values (account, shared);
    begin
      update fulbo_parejo.roster_preferences set active_roster_id = private where user_id = account;
      raise exception 'Member remembered an inaccessible roster';
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub', 'e1b00000-0000-4000-8000-000000000004', true);
  if exists (select 1 from fulbo_parejo.rosters where id in (shared, private)) then
    raise exception 'An unrelated authenticated account read roster metadata';
  end if;
end;
$$;

rollback;
