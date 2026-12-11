-- Apply the production migration chain to an isolated database before running this file.
-- Web Push: device subscriptions, per-account preferences, the delivery outbox filled by
-- the "result recorded" trigger, and the sender-only functions (role fulbo_push_sender).
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, raw_user_meta_data) values
  ('15000000-0000-0000-0000-000000000001', '{"name":"Owner"}'),
  ('15000000-0000-0000-0000-000000000002', '{"name":"Linked Ana"}'),
  ('15000000-0000-0000-0000-000000000003', '{"name":"Linked Beto"}'),
  ('15000000-0000-0000-0000-000000000004', '{"name":"Linked Owner Player"}'),
  ('15000000-0000-0000-0000-000000000005', '{"name":"Outsider"}');
insert into fulbo_parejo.rosters(id, owner_id, name) values
  ('25000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000001', 'Los del jueves');
insert into fulbo_parejo.players(id, roster_id, name, base_rating, learned_rating, elo_seed, icon, color) values
  ('35000000-0000-0000-0000-00000000000a', '25000000-0000-0000-0000-000000000001', 'Ana', 61, 61, 61, 'A', '#ff0000'),
  ('35000000-0000-0000-0000-00000000000b', '25000000-0000-0000-0000-000000000001', 'Beto', 72, 72, 72, 'B', '#00ff00'),
  ('35000000-0000-0000-0000-00000000000c', '25000000-0000-0000-0000-000000000001', 'Caro', 55, 55, 55, 'C', '#0000ff'),
  ('35000000-0000-0000-0000-00000000000d', '25000000-0000-0000-0000-000000000001', 'Dani', 66, 66, 66, 'D', '#000000');
-- Ana and Beto have linked accounts; Dani is linked to the owner (who records the result);
-- Caro has only a pending link.
insert into fulbo_parejo.player_accounts(player_id, roster_id, user_id, linked_at, invite_token_hash, invite_expires_at) values
  ('35000000-0000-0000-0000-00000000000a', '25000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000002', now(), null, null),
  ('35000000-0000-0000-0000-00000000000b', '25000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000003', now(), null, null),
  ('35000000-0000-0000-0000-00000000000d', '25000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000001', now(), null, null),
  ('35000000-0000-0000-0000-00000000000c', '25000000-0000-0000-0000-000000000001', null, null, 'pending-hash', now() + interval '1 day');

create function pg_temp.as_user(p_user text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_sender() returns void language sql as $$
  select set_config('request.jwt.claim.sub', '', true), set_config('role', 'fulbo_push_sender', true);
$$;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('request.jwt.claim.sub', '', true), set_config('role', 'postgres', true);
$$;
create function pg_temp.expect_error(p_sql text, p_message text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected failure: %', p_sql;
exception when others then
  if sqlerrm = 'expected failure: ' || p_sql then raise; end if;
  if p_message is not null and position(p_message in sqlerrm) = 0 then
    raise exception 'wrong error for %: % (expected %)', p_sql, sqlerrm, p_message;
  end if;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, fulbo_push_sender;

-- Subscriptions: register, validate, move between accounts, cap per account, unregister.
do $test$
declare
  ana constant text := '15000000-0000-0000-0000-000000000002';
  beto constant text := '15000000-0000-0000-0000-000000000003';
  outsider constant text := '15000000-0000-0000-0000-000000000005';
  key constant text := repeat('B', 87);
  secret constant text := repeat('a', 22);
  fcm constant text := 'https://fcm.googleapis.com/fcm/send/ana-device-1';
  v_count integer;
begin
  perform pg_temp.as_user('');
  perform pg_temp.expect_error(format('select fulbo_parejo.register_push_subscription(%L, %L, %L)', fcm, key, secret), 'Iniciá sesión');

  perform pg_temp.as_user(ana);
  -- Only https endpoints of the known push services; no userinfo, other hosts, http or spaces.
  perform pg_temp.expect_error(format('select fulbo_parejo.register_push_subscription(%L, %L, %L)', bad, key, secret), 'no admitido')
  from unnest(array[
    'http://fcm.googleapis.com/fcm/send/x',
    'https://evil.example/fcm/send/x',
    'https://fcm.googleapis.com.evil.example/x',
    'https://fcm.googleapis.com@evil.example/x',
    'https://fcm.googleapis.com:8443/x',
    'https://fcm.googleapis.com/x y',
    'https://169.254.169.254/latest',
    'https://localhost/x',
    ''
  ]) as bad;
  perform pg_temp.expect_error(format('select fulbo_parejo.register_push_subscription(%L, %L, %L)', fcm, 'short', secret), 'Claves');
  perform pg_temp.expect_error(format('select fulbo_parejo.register_push_subscription(%L, %L, %L)', fcm, key, 'not/base64url!!!!!!!!!'), 'Claves');

  perform fulbo_parejo.register_push_subscription(fcm, key || '=', secret || '==');
  perform fulbo_parejo.register_push_subscription(fcm, key, secret);  -- idempotent
  perform fulbo_parejo.register_push_subscription('https://updates.push.services.mozilla.com/wpush/v2/gAAAA', key, secret);
  perform fulbo_parejo.register_push_subscription('https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB%2b', key, secret);
  perform fulbo_parejo.register_push_subscription('https://web.push.apple.com/QGuQyavXutnMH', key, secret);

  perform pg_temp.as_admin();
  select count(*) into v_count from fulbo_parejo.push_subscriptions where user_id = ana::uuid;
  if v_count <> 4 then raise exception 'ana should have 4 devices, has %', v_count; end if;
  if exists (select 1 from fulbo_parejo.push_subscriptions where p256dh like '%=' or auth_secret like '%=') then
    raise exception 'keys must be stored without base64 padding';
  end if;

  -- The same browser endpoint signed in with another account now belongs to that account.
  perform pg_temp.as_user(beto);
  perform fulbo_parejo.register_push_subscription('https://web.push.apple.com/QGuQyavXutnMH', key, secret);
  perform pg_temp.as_admin();
  if (select user_id from fulbo_parejo.push_subscriptions where endpoint = 'https://web.push.apple.com/QGuQyavXutnMH') <> beto::uuid then
    raise exception 'endpoint should move to the account that registered it last';
  end if;

  -- At most 10 devices per account: the least recently seen are dropped.
  perform pg_temp.as_user(outsider);
  for i in 1..12 loop
    perform fulbo_parejo.register_push_subscription('https://fcm.googleapis.com/fcm/send/outsider-' || i, key, secret);
  end loop;
  perform pg_temp.as_admin();
  update fulbo_parejo.push_subscriptions set last_seen_at = now() - interval '1 day' where endpoint = 'https://fcm.googleapis.com/fcm/send/outsider-12';
  perform pg_temp.as_user(outsider);
  perform fulbo_parejo.register_push_subscription('https://fcm.googleapis.com/fcm/send/outsider-13', key, secret);
  perform pg_temp.as_admin();
  select count(*) into v_count from fulbo_parejo.push_subscriptions where user_id = outsider::uuid;
  if v_count <> 10 then raise exception 'cap should keep 10 devices, kept %', v_count; end if;
  if exists (select 1 from fulbo_parejo.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/outsider-12') then
    raise exception 'the least recently seen device should be dropped first';
  end if;

  -- Unregister removes only the caller's own subscription.
  perform pg_temp.as_user(outsider);
  perform fulbo_parejo.unregister_push_subscription(fcm);
  perform pg_temp.as_admin();
  if not exists (select 1 from fulbo_parejo.push_subscriptions where endpoint = fcm) then
    raise exception 'another account must not unregister ana''s device';
  end if;
  perform pg_temp.as_user(ana);
  perform fulbo_parejo.unregister_push_subscription(fcm);
  perform pg_temp.as_admin();
  if exists (select 1 from fulbo_parejo.push_subscriptions where endpoint = fcm) then raise exception 'unregister failed'; end if;
end;
$test$;

-- Preferences: defaults without a row, validation, upsert; only the caller's own row.
do $test$
declare
  ana constant text := '15000000-0000-0000-0000-000000000002';
  v record;
begin
  perform pg_temp.as_user('');
  perform pg_temp.expect_error('select * from fulbo_parejo.get_notification_preferences()', 'Iniciá sesión');
  perform pg_temp.as_user(ana);
  select * into v from fulbo_parejo.get_notification_preferences();
  if row(v.match_results, v.quiet_start, v.quiet_end, v.time_zone) is distinct from row(true, 23::smallint, 8::smallint, 'America/Argentina/Buenos_Aires') then
    raise exception 'unexpected defaults: %', v;
  end if;
  perform pg_temp.expect_error($$select fulbo_parejo.set_notification_preferences(true, 22::smallint, 7::smallint, 'Mars/Olympus')$$, 'Zona horaria');
  perform pg_temp.expect_error($$select fulbo_parejo.set_notification_preferences(true, 22::smallint, null, 'America/Argentina/Buenos_Aires')$$, 'Horario de silencio');
  perform pg_temp.expect_error($$select fulbo_parejo.set_notification_preferences(true, 22::smallint, 22::smallint, 'America/Argentina/Buenos_Aires')$$, 'Horario de silencio');
  perform pg_temp.expect_error($$select fulbo_parejo.set_notification_preferences(true, 24::smallint, 7::smallint, 'America/Argentina/Buenos_Aires')$$, 'Horario de silencio');
  perform pg_temp.expect_error($$select fulbo_parejo.set_notification_preferences(null, 22::smallint, 7::smallint, 'America/Argentina/Buenos_Aires')$$, null);
  perform fulbo_parejo.set_notification_preferences(false, null, null, 'Europe/Madrid');
  select * into v from fulbo_parejo.get_notification_preferences();
  if row(v.match_results, v.quiet_start, v.quiet_end, v.time_zone) is distinct from row(false, null::smallint, null::smallint, 'Europe/Madrid') then
    raise exception 'preferences not stored: %', v;
  end if;
  perform fulbo_parejo.set_notification_preferences(true, 22::smallint, 7::smallint, 'America/Argentina/Buenos_Aires');
end;
$test$;

-- Clients never touch the tables directly, and RLS is on.
do $test$
declare
  t text;
begin
  foreach t in array array['push_subscriptions', 'notification_preferences', 'notification_outbox'] loop
    if not (select relrowsecurity from pg_class where oid = ('fulbo_parejo.' || t)::regclass) then raise exception 'RLS off on %', t; end if;
    if has_table_privilege('authenticated', 'fulbo_parejo.' || t, 'select, insert, update, delete')
       or has_table_privilege('anon', 'fulbo_parejo.' || t, 'select, insert, update, delete')
       or has_table_privilege('fulbo_push_sender', 'fulbo_parejo.' || t, 'select, insert, update, delete') then
      raise exception '% is granted to a client or the sender', t;
    end if;
  end loop;
end;
$test$;

-- Trigger: a recorded result queues one notice per linked account of a participant,
-- never for the account that recorded it, nor for pending links or non-participants.
do $test$
declare
  owner constant text := '15000000-0000-0000-0000-000000000001';
  roster constant uuid := '25000000-0000-0000-0000-000000000001';
  ana constant uuid := '35000000-0000-0000-0000-00000000000a';
  beto constant uuid := '35000000-0000-0000-0000-00000000000b';
  caro constant uuid := '35000000-0000-0000-0000-00000000000c';
  dani constant uuid := '35000000-0000-0000-0000-00000000000d';
  v_match uuid;
  v_text text;
begin
  perform pg_temp.as_user(owner);
  v_match := fulbo_parejo.record_match_with_guests(roster, jsonb_build_array(ana, caro), jsonb_build_array(beto, dani), null, 'team_one', 2,
    jsonb_build_array(jsonb_build_object('player_id', ana, 'performance_rating', 0), jsonb_build_object('player_id', beto, 'performance_rating', 0),
      jsonb_build_object('player_id', caro, 'performance_rating', 0), jsonb_build_object('player_id', dani, 'performance_rating', 0)), '[]'::jsonb);
  perform pg_temp.as_admin();
  select string_agg(u.raw_user_meta_data ->> 'name' || ':' || (o.data ->> 'result') || ':' || coalesce(o.data ->> 'goal_difference', '-')
                    || ':' || (o.data ->> 'roster_name') || ':' || o.status, ',' order by u.raw_user_meta_data ->> 'name')
    into v_text
    from fulbo_parejo.notification_outbox o join auth.users u on u.id = o.user_id
    where o.data ->> 'match_id' = v_match::text and o.kind = 'match_result';
  if v_text is distinct from 'Linked Ana:win:2:Los del jueves:pending,Linked Beto:loss:2:Los del jueves:pending' then
    raise exception 'unexpected outbox rows: %', v_text;
  end if;
  if exists (select 1 from fulbo_parejo.notification_outbox where data ->> 'match_id' = v_match::text
             and data ->> 'player_id' is distinct from case user_id when '15000000-0000-0000-0000-000000000002' then ana::text else beto::text end) then
    raise exception 'player_id must be the recipient''s own player';
  end if;

  -- Idempotent: the same result inserted again (delete + insert) queues nothing new.
  -- (Still acting for the owner, who recorded it.)
  perform set_config('request.jwt.claim.sub', owner, true);
  delete from fulbo_parejo.match_results where match_id = v_match;
  insert into fulbo_parejo.match_results(match_id, outcome, goal_difference) values (v_match, 'draw', null);
  if (select count(*) from fulbo_parejo.notification_outbox where data ->> 'match_id' = v_match::text) <> 2 then
    raise exception 'dedupe key must prevent duplicate notices';
  end if;
  -- Editing a result does not notify again.
  update fulbo_parejo.match_results set outcome = 'team_two' where match_id = v_match;
  if (select count(*) from fulbo_parejo.notification_outbox where data ->> 'match_id' = v_match::text) <> 2 then
    raise exception 'an edit must not queue notices';
  end if;
end;
$test$;

-- Sender: only fulbo_push_sender claims and completes work; leases, retries, deferrals,
-- quiet-hour data, delivery bookkeeping, expiry and pruning.
do $test$
declare
  ana constant text := '15000000-0000-0000-0000-000000000002';
  beto constant text := '15000000-0000-0000-0000-000000000003';
  key constant text := repeat('B', 87);
  secret constant text := repeat('a', 22);
  v record;
  v_ana uuid;
  v_beto uuid;
  v_sub uuid;
  v_count integer;
begin
  -- Ana keeps a single device for this section.
  perform pg_temp.as_admin();
  delete from fulbo_parejo.push_subscriptions where user_id = ana::uuid;
  perform pg_temp.as_user(ana);
  perform fulbo_parejo.register_push_subscription('https://fcm.googleapis.com/fcm/send/ana-phone', key, secret);
  perform pg_temp.expect_error('select * from fulbo_parejo.push_claim_batch(10)', 'permission denied');
  perform pg_temp.expect_error($$select fulbo_parejo.push_complete(gen_random_uuid(), 'sent', null, null)$$, 'permission denied');
  perform pg_temp.expect_error($$select fulbo_parejo.push_record_delivery(gen_random_uuid(), 'gone')$$, 'permission denied');
  perform pg_temp.expect_error('select fulbo_parejo.push_prune()', 'permission denied');

  perform pg_temp.as_sender();
  perform pg_temp.expect_error('select * from fulbo_parejo.push_claim_batch(0)', 'limit');
  v_count := 0;
  for v in select * from fulbo_parejo.push_claim_batch(10) loop
    v_count := v_count + 1;
    if v.user_id = ana::uuid then
      v_ana := v.outbox_id;
      if v.attempts <> 1 or not v.enabled or v.quiet_start <> 22 or v.quiet_end <> 7 or v.time_zone <> 'America/Argentina/Buenos_Aires'
         or v.sent_last_hour <> 0 or jsonb_array_length(v.subscriptions) <> 1
         or v.subscriptions -> 0 ->> 'endpoint' <> 'https://fcm.googleapis.com/fcm/send/ana-phone'
         or v.subscriptions -> 0 ->> 'p256dh' <> key or v.subscriptions -> 0 ->> 'auth' <> secret
         or v.data ->> 'result' <> 'win' or v.kind <> 'match_result' then
        raise exception 'unexpected claim for ana: %', row_to_json(v);
      end if;
      v_sub := (v.subscriptions -> 0 ->> 'id')::uuid;
    else
      v_beto := v.outbox_id;
      -- Beto has a device registered above (the Apple endpoint moved to him) and default preferences.
      if v.quiet_start <> 23 or v.quiet_end <> 8 or not v.enabled or jsonb_array_length(v.subscriptions) <> 1 then
        raise exception 'unexpected claim for beto: %', row_to_json(v);
      end if;
    end if;
  end loop;
  if v_count <> 2 then raise exception 'expected 2 claimed rows, got %', v_count; end if;
  -- Leased rows are not handed out twice.
  if exists (select 1 from fulbo_parejo.push_claim_batch(10)) then raise exception 'lease ignored'; end if;

  perform fulbo_parejo.push_record_delivery(v_sub, 'ok');
  perform fulbo_parejo.push_complete(v_ana, 'sent', null, null);
  perform pg_temp.expect_error(format('select fulbo_parejo.push_complete(%L, %L, null, null)', v_ana, 'bogus'), 'status');
  -- A deferral (quiet hours) does not consume an attempt; a retry does.
  perform fulbo_parejo.push_complete(v_beto, 'defer', now() - interval '1 second', 'quiet_hours');
  for v in select * from fulbo_parejo.push_claim_batch(10) loop
    if v.outbox_id <> v_beto or v.attempts <> 1 then raise exception 'defer should keep attempts: %', row_to_json(v); end if;
  end loop;
  perform fulbo_parejo.push_complete(v_beto, 'retry', now() + interval '1 hour', 'push service 503');
  if exists (select 1 from fulbo_parejo.push_claim_batch(10)) then raise exception 'retry must wait until not_before'; end if;

  perform pg_temp.as_admin();
  if (select row(status, last_error, claimed_until is null, finished_at is not null) from fulbo_parejo.notification_outbox where id = v_ana)
     is distinct from row('sent'::text, null::text, true, true) then raise exception 'sent row not finished'; end if;
  if (select last_success_at is null or failure_count <> 0 from fulbo_parejo.push_subscriptions where id = v_sub) then
    raise exception 'ok delivery not recorded';
  end if;
  -- Ana's sent notice counts towards her hourly rate limit on the next claim.
  insert into fulbo_parejo.notification_outbox(user_id, kind, dedupe_key, data)
    values (ana::uuid, 'match_result', 'test:rate', '{"result":"draw"}');
  perform pg_temp.as_sender();
  for v in select * from fulbo_parejo.push_claim_batch(10) loop
    if v.sent_last_hour <> 1 then raise exception 'sent_last_hour should be 1: %', row_to_json(v); end if;
    perform fulbo_parejo.push_complete(v.outbox_id, 'skipped', null, 'rate_limited');
  end loop;

  -- 404/410: the device is gone and removed. Repeated errors remove it after 10 failures.
  perform fulbo_parejo.push_record_delivery(v_sub, 'gone');
  perform pg_temp.as_admin();
  if exists (select 1 from fulbo_parejo.push_subscriptions where id = v_sub) then raise exception 'gone device kept'; end if;
  select id into v_sub from fulbo_parejo.push_subscriptions where user_id = beto::uuid limit 1;
  perform pg_temp.as_sender();
  for i in 1..9 loop perform fulbo_parejo.push_record_delivery(v_sub, 'error'); end loop;
  perform pg_temp.as_admin();
  if (select failure_count from fulbo_parejo.push_subscriptions where id = v_sub) <> 9 then raise exception 'failures not counted'; end if;
  perform pg_temp.as_sender();
  perform fulbo_parejo.push_record_delivery(v_sub, 'error');
  perform pg_temp.as_admin();
  if exists (select 1 from fulbo_parejo.push_subscriptions where id = v_sub) then raise exception 'failing device kept after 10 errors'; end if;

  -- Expired pending work is closed without being handed out; old finished rows are pruned.
  update fulbo_parejo.notification_outbox set expires_at = now() - interval '1 second', not_before = now() - interval '1 hour' where id = v_beto;
  perform pg_temp.as_sender();
  if exists (select 1 from fulbo_parejo.push_claim_batch(10)) then raise exception 'expired row handed out'; end if;
  perform pg_temp.as_admin();
  if (select row(status, last_error) from fulbo_parejo.notification_outbox where id = v_beto) is distinct from row('failed'::text, 'expired'::text) then
    raise exception 'expired row not closed';
  end if;
  update fulbo_parejo.notification_outbox set finished_at = now() - interval '15 days' where id = v_ana;
  perform pg_temp.as_sender();
  if fulbo_parejo.push_prune() <> 1 then raise exception 'prune should delete exactly the old finished row'; end if;
end;
$test$;

-- The sender role: NOLOGIN, no elevated attributes, no table access, and the only
-- fulbo_parejo functions it can execute are its four.
do $test$
declare
  v_extra text;
begin
  if exists (select 1 from pg_roles where rolname = 'fulbo_push_sender'
             and (rolcanlogin or rolsuper or rolinherit or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication)) then
    raise exception 'fulbo_push_sender must be NOLOGIN NOINHERIT without elevated attributes';
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname in ('auth', 'fulbo_parejo') and c.relkind in ('r', 'p', 'v', 'm', 'f')
               and (has_table_privilege('fulbo_push_sender', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                    or has_any_column_privilege('fulbo_push_sender', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))) then
    raise exception 'fulbo_push_sender has table privileges';
  end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v_extra
    from pg_proc p where p.pronamespace = 'fulbo_parejo'::regnamespace
      and has_function_privilege('fulbo_push_sender', p.oid, 'EXECUTE')
      and p.proname not in ('push_claim_batch', 'push_complete', 'push_record_delivery', 'push_prune');
  if v_extra is not null then raise exception 'fulbo_push_sender can execute other functions: %', v_extra; end if;
  if has_schema_privilege('fulbo_push_sender', 'auth', 'USAGE') then raise exception 'sender must not use the auth schema'; end if;
  if has_function_privilege('anon', 'fulbo_parejo.register_push_subscription(text,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'fulbo_parejo.register_push_subscription(text,text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'fulbo_parejo.enqueue_match_result_notifications()', 'EXECUTE') then
    raise exception 'client grants are wrong';
  end if;
end;
$test$;

-- Deleting an account removes its devices, preferences and queued notices.
do $test$
begin
  perform pg_temp.as_admin();
  delete from auth.users where id = '15000000-0000-0000-0000-000000000002';
  if exists (select 1 from fulbo_parejo.push_subscriptions where user_id = '15000000-0000-0000-0000-000000000002')
     or exists (select 1 from fulbo_parejo.notification_preferences where user_id = '15000000-0000-0000-0000-000000000002')
     or exists (select 1 from fulbo_parejo.notification_outbox where user_id = '15000000-0000-0000-0000-000000000002') then
    raise exception 'account deletion must cascade to push data';
  end if;
end;
$test$;
rollback;
