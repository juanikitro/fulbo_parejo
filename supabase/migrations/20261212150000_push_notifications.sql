-- Web Push notifications: device subscriptions, per-account preferences and a delivery
-- outbox. Clients reach the tables only through the SECURITY DEFINER RPCs below; the
-- private sender service (infra/railway/push-sender.ts) connects as the dedicated
-- NOLOGIN role fulbo_push_sender and can execute only the four push_* sender functions.
-- See docs/push-notifications.md.

create role fulbo_push_sender nologin noinherit;
grant usage on schema fulbo_parejo to fulbo_push_sender;

-- Only https endpoints of the browser push services. The sender POSTs to this URL, so
-- an arbitrary host would turn it into a request forwarder (SSRF). No userinfo or port:
-- the host must be followed directly by '/'.
create function fulbo_parejo.push_endpoint_allowed(p_endpoint text)
returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(length(p_endpoint) between 20 and 1024
    and p_endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/[!-~]+$', false)
$$;
revoke all on function fulbo_parejo.push_endpoint_allowed(text) from public, anon, authenticated;

create table fulbo_parejo.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (fulbo_parejo.push_endpoint_allowed(endpoint)),
  -- Unpadded base64url: P-256 public key (65 bytes) and auth secret (16 bytes).
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_secret text not null check (auth_secret ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0 check (failure_count >= 0)
);
create index push_subscriptions_user_idx on fulbo_parejo.push_subscriptions(user_id);
comment on table fulbo_parejo.push_subscriptions is
  'Web Push subscriptions, one row per browser/device. Clients use register/unregister_push_subscription; the sender reads them through push_claim_batch.';
alter table fulbo_parejo.push_subscriptions enable row level security;
revoke all on fulbo_parejo.push_subscriptions from public, anon, authenticated;

-- One row per account once it changes a default. No row means: match results on,
-- quiet hours 23-8 in Buenos Aires time.
create table fulbo_parejo.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  match_results boolean not null default true,
  quiet_start smallint default 23 check (quiet_start between 0 and 23),
  quiet_end smallint default 8 check (quiet_end between 0 and 23),
  time_zone text not null default 'America/Argentina/Buenos_Aires' check (length(time_zone) between 1 and 64),
  updated_at timestamptz not null default now(),
  constraint notification_preferences_quiet_pair
    check ((quiet_start is null) = (quiet_end is null) and (quiet_start is null or quiet_start <> quiet_end))
);
alter table fulbo_parejo.notification_preferences enable row level security;
revoke all on fulbo_parejo.notification_preferences from public, anon, authenticated;

-- Transactional outbox: written in the same transaction as the event, delivered later by
-- the sender. dedupe_key makes every notice idempotent.
create table fulbo_parejo.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('match_result')),
  dedupe_key text not null unique check (length(dedupe_key) <= 200),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'sent', 'skipped', 'failed')),
  attempts smallint not null default 0 check (attempts >= 0),
  not_before timestamptz not null default now(),
  claimed_until timestamptz,
  expires_at timestamptz not null default now() + interval '2 days',
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  last_error text check (length(last_error) <= 200)
);
create index notification_outbox_due_idx on fulbo_parejo.notification_outbox (not_before) where status = 'pending';
create index notification_outbox_user_sent_idx on fulbo_parejo.notification_outbox (user_id, finished_at) where status = 'sent';
alter table fulbo_parejo.notification_outbox enable row level security;
revoke all on fulbo_parejo.notification_outbox from public, anon, authenticated;

-- Client: register (or refresh) this device for the signed-in account.
create function fulbo_parejo.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_key text := rtrim(coalesce(p_p256dh, ''), '=');
  v_secret text := rtrim(coalesce(p_auth, ''), '=');
begin
  if v_user is null then raise exception 'Iniciá sesión para activar las notificaciones.' using errcode = '42501'; end if;
  if not push_endpoint_allowed(p_endpoint) then
    raise exception 'Servicio de notificaciones no admitido.' using errcode = '22023';
  end if;
  if v_key !~ '^[A-Za-z0-9_-]{87}$' or v_secret !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'Claves de suscripción inválidas.' using errcode = '22023';
  end if;
  -- An endpoint is a capability only its browser knows; the account that registers it
  -- last (the one signed in on that device) owns it.
  insert into push_subscriptions (user_id, endpoint, p256dh, auth_secret)
  values (v_user, p_endpoint, v_key, v_secret)
  on conflict (endpoint) do update set
    user_id = excluded.user_id, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret,
    last_seen_at = now(), failure_count = 0;
  -- At most 10 devices per account: drop the least recently seen ones.
  delete from push_subscriptions where id in (
    select id from push_subscriptions where user_id = v_user
    order by last_seen_at desc, created_at desc, id offset 10
  );
end;
$$;
revoke all on function fulbo_parejo.register_push_subscription(text, text, text) from public, anon, authenticated;
grant execute on function fulbo_parejo.register_push_subscription(text, text, text) to authenticated;

-- Client: forget this device. Only the caller's own subscription is removed.
create function fulbo_parejo.unregister_push_subscription(p_endpoint text)
returns void
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Iniciá sesión para administrar las notificaciones.' using errcode = '42501'; end if;
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end;
$$;
revoke all on function fulbo_parejo.unregister_push_subscription(text) from public, anon, authenticated;
grant execute on function fulbo_parejo.unregister_push_subscription(text) to authenticated;

create function fulbo_parejo.get_notification_preferences()
returns table (match_results boolean, quiet_start smallint, quiet_end smallint, time_zone text)
language plpgsql stable security definer set search_path = fulbo_parejo, pg_temp as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'Iniciá sesión para ver tus notificaciones.' using errcode = '42501'; end if;
  return query
  select coalesce(p.match_results, true),
    case when p.user_id is null then 23::smallint else p.quiet_start end,
    case when p.user_id is null then 8::smallint else p.quiet_end end,
    coalesce(p.time_zone, 'America/Argentina/Buenos_Aires')
  from (select auth.uid() as uid) me left join notification_preferences p on p.user_id = me.uid;
end;
$$;
revoke all on function fulbo_parejo.get_notification_preferences() from public, anon, authenticated;
grant execute on function fulbo_parejo.get_notification_preferences() to authenticated;

-- Client: opt in/out per notification kind and set quiet hours (both null disables them).
create function fulbo_parejo.set_notification_preferences(
  p_match_results boolean, p_quiet_start smallint, p_quiet_end smallint, p_time_zone text
)
returns void
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Iniciá sesión para administrar las notificaciones.' using errcode = '42501'; end if;
  if p_match_results is null then raise exception 'Falta indicar si querés avisos de resultados.' using errcode = '22023'; end if;
  if (p_quiet_start is null) <> (p_quiet_end is null) or p_quiet_start = p_quiet_end
     or p_quiet_start not between 0 and 23 or p_quiet_end not between 0 and 23 then
    raise exception 'Horario de silencio inválido.' using errcode = '22023';
  end if;
  if p_time_zone is null or length(p_time_zone) > 64 or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    raise exception 'Zona horaria inválida.' using errcode = '22023';
  end if;
  insert into notification_preferences (user_id, match_results, quiet_start, quiet_end, time_zone, updated_at)
  values (auth.uid(), p_match_results, p_quiet_start, p_quiet_end, p_time_zone, now())
  on conflict (user_id) do update set
    match_results = excluded.match_results, quiet_start = excluded.quiet_start,
    quiet_end = excluded.quiet_end, time_zone = excluded.time_zone, updated_at = now();
end;
$$;
revoke all on function fulbo_parejo.set_notification_preferences(boolean, smallint, smallint, text) from public, anon, authenticated;
grant execute on function fulbo_parejo.set_notification_preferences(boolean, smallint, smallint, text) to authenticated;

-- Reference trigger: a recorded result queues a notice for every linked account
-- (Cuenta vinculada) of a participant, except the account that recorded it. The data
-- carries only what that account already sees in Mi ficha. Edits (UPDATE) do not notify.
create function fulbo_parejo.enqueue_match_result_notifications()
returns trigger
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_count integer;
begin
  begin
    insert into notification_outbox (user_id, kind, dedupe_key, data)
    select a.user_id, 'match_result', 'match_result:' || new.match_id || ':' || a.user_id,
      jsonb_build_object(
        'match_id', new.match_id,
        'player_id', me.player_id,
        'roster_name', coalesce(nullif(trim(r.name), ''), 'Plantel'),
        'result', case when new.outcome = 'draw' then 'draw'
                       when (new.outcome = 'team_one') = (me.team = 1) then 'win' else 'loss' end,
        'goal_difference', new.goal_difference)
    from match_participants me
    join player_accounts a on a.player_id = me.player_id and a.user_id is not null
    join matches m on m.id = me.match_id
    join rosters r on r.id = m.roster_id
    where me.match_id = new.match_id and a.user_id is distinct from auth.uid()
    on conflict (dedupe_key) do nothing;
    get diagnostics v_count = row_count;
    if v_count > 0 then perform pg_notify('fulbo_push', 'outbox'); end if;
  exception when others then
    -- Notifications are best effort: never block recording a result.
    raise warning 'push notifications not queued for match %: %', new.match_id, sqlstate;
  end;
  return null;
end;
$$;
revoke all on function fulbo_parejo.enqueue_match_result_notifications() from public, anon, authenticated;
create trigger match_results_enqueue_push
after insert on fulbo_parejo.match_results
for each row execute function fulbo_parejo.enqueue_match_result_notifications();

-- Sender: lease up to p_limit due notices for 2 minutes, with the recipient's preferences,
-- notices sent in the last hour (rate limit) and devices. Expired notices are closed first.
create function fulbo_parejo.push_claim_batch(p_limit integer)
returns table (
  outbox_id uuid, user_id uuid, kind text, data jsonb, attempts smallint, created_at timestamptz,
  enabled boolean, quiet_start smallint, quiet_end smallint, time_zone text,
  sent_last_hour integer, subscriptions jsonb
)
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
#variable_conflict use_column
begin
  if p_limit is null or p_limit not between 1 and 200 then raise exception 'push_claim_batch: invalid limit'; end if;
  update notification_outbox set status = 'failed', finished_at = now(), claimed_until = null, last_error = 'expired'
  where status = 'pending' and expires_at <= now();
  return query
  with due as (
    select o.id from notification_outbox o
    where o.status = 'pending' and o.not_before <= now() and (o.claimed_until is null or o.claimed_until < now())
    order by o.not_before, o.created_at, o.id
    limit p_limit
    for update skip locked
  ), claimed as (
    update notification_outbox o set claimed_until = now() + interval '2 minutes', attempts = o.attempts + 1
    from due where o.id = due.id
    returning o.id, o.user_id, o.kind, o.data, o.attempts, o.created_at
  )
  select c.id, c.user_id, c.kind, c.data, c.attempts, c.created_at,
    case c.kind when 'match_result' then coalesce(p.match_results, true) else false end,
    case when p.user_id is null then 23::smallint else p.quiet_start end,
    case when p.user_id is null then 8::smallint else p.quiet_end end,
    coalesce(p.time_zone, 'America/Argentina/Buenos_Aires'),
    (select count(*)::integer from notification_outbox s
      where s.user_id = c.user_id and s.status = 'sent' and s.finished_at > now() - interval '1 hour'),
    coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth_secret)
                               order by s.last_seen_at desc, s.id)
              from push_subscriptions s where s.user_id = c.user_id), '[]'::jsonb)
  from claimed c left join notification_preferences p on p.user_id = c.user_id
  order by c.created_at, c.id;
end;
$$;

-- Sender: finish a leased notice (sent, skipped, failed), retry it later (counts as an
-- attempt) or defer it (quiet hours; the attempt is given back).
create function fulbo_parejo.push_complete(p_outbox_id uuid, p_status text, p_not_before timestamptz, p_error text)
returns void
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
begin
  if p_status in ('sent', 'skipped', 'failed') then
    update notification_outbox set status = p_status, finished_at = now(), claimed_until = null, last_error = left(p_error, 200)
    where id = p_outbox_id and status = 'pending';
  elsif p_status in ('retry', 'defer') then
    update notification_outbox set
      not_before = greatest(coalesce(p_not_before, now()), now()), claimed_until = null, last_error = left(p_error, 200),
      attempts = case when p_status = 'defer' then greatest(attempts - 1, 0) else attempts end
    where id = p_outbox_id and status = 'pending';
  else
    raise exception 'push_complete: invalid status';
  end if;
end;
$$;

-- Sender: per-device outcome. 404/410 means the subscription is gone; ten consecutive
-- errors (for example after a VAPID key rotation) also drop it.
create function fulbo_parejo.push_record_delivery(p_subscription_id uuid, p_result text)
returns void
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
begin
  if p_result = 'ok' then
    update push_subscriptions set last_success_at = now(), failure_count = 0 where id = p_subscription_id;
  elsif p_result = 'gone' then
    delete from push_subscriptions where id = p_subscription_id;
  elsif p_result = 'error' then
    update push_subscriptions set failure_count = failure_count + 1 where id = p_subscription_id;
    delete from push_subscriptions where id = p_subscription_id and failure_count >= 10;
  else
    raise exception 'push_record_delivery: invalid result';
  end if;
end;
$$;

-- Sender: delete finished notices older than 14 days.
create function fulbo_parejo.push_prune()
returns integer
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$
declare
  v_count integer;
begin
  delete from notification_outbox where status <> 'pending' and finished_at < now() - interval '14 days';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function fulbo_parejo.push_claim_batch(integer) from public, anon, authenticated;
revoke all on function fulbo_parejo.push_complete(uuid, text, timestamptz, text) from public, anon, authenticated;
revoke all on function fulbo_parejo.push_record_delivery(uuid, text) from public, anon, authenticated;
revoke all on function fulbo_parejo.push_prune() from public, anon, authenticated;
grant execute on function fulbo_parejo.push_claim_batch(integer) to fulbo_push_sender;
grant execute on function fulbo_parejo.push_complete(uuid, text, timestamptz, text) to fulbo_push_sender;
grant execute on function fulbo_parejo.push_record_delivery(uuid, text) to fulbo_push_sender;
grant execute on function fulbo_parejo.push_prune() to fulbo_push_sender;
