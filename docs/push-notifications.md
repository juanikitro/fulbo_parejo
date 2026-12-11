# Push notifications (Web Push)

## 1. Outcome

- Each device opts in from the **Cuenta** dialog (a switch that appears only when the build has `VITE_VAPID_PUBLIC_KEY`). The permission prompt runs from that tap.
- When a result is recorded, the **Cuenta vinculada** of every player who played gets **"Resultado cargado · <Plantel>"**. Tapping it opens **Mi ficha**.
- Not yet: no UI for quiet hours or per-kind preferences (RPCs exist), no other notification kinds, no real-delivery check against FCM, Mozilla, WNS or Apple (see sections 8 and 9).

## 2. Why this reference trigger

- The result is the only existing event that concerns someone who is not in the app at that moment.
- The linked account already sees the result in Mi ficha, so the notice exposes nothing new.
- It closes the loop that feeds ratings: a played match becomes a recorded one.
- Matches are recorded together with their result, so "teams ready" has no separate event yet.

## 3. Architecture

```mermaid
flowchart LR
  A[Client: Cuenta switch] -->|Notification.requestPermission + pushManager.subscribe| B[register_push_subscription RPC]
  B --> C[(push_subscriptions)]
  D[record_match*] --> E[match_results insert]
  E -->|trigger, best effort| F[(notification_outbox)]
  E -->|pg_notify fulbo_push| G
  F --> G[push-sender: LISTEN + 30 s poll]
  G --> H[push_claim_batch]
  H --> I[policy: prefs, quiet hours, rate limit]
  I --> J[web-push generateRequestDetails + fetch]
  J --> K[Push service: FCM / Mozilla / WNS / Apple]
  K --> L[sw.js push event]
  L --> M[notificationclick -> Mi ficha]
```

Code: `supabase/migrations/20261212140000_push_notifications.sql`, `infra/railway/push-sender.ts`, `src/domain/pushPolicy.ts`, `src/domain/pushDelivery.ts`, `src/domain/pushMessages.ts`, `src/lib/pushNotifications.ts`, `public/sw.js`, `src/views/AccountDialog.tsx`.

## 4. Data model (`fulbo_parejo`)

| Table | Purpose | Key columns and defaults |
|-------|---------|--------------------------|
| `push_subscriptions` | One row per device | `endpoint` unique, allow-listed; `p256dh`, `auth_secret` format-checked; `last_seen_at`; `failure_count` (default 0). Max 10 devices per account |
| `notification_preferences` | One row per account once a default changes | `match_results` true; `quiet_start` 23, `quiet_end` 8, `time_zone` `America/Argentina/Buenos_Aires`. No row means defaults |
| `notification_outbox` | Queue of notices | `kind` (`match_result`), `dedupe_key` unique, `data` jsonb, `status` pending/sent/skipped/failed, `attempts`, `not_before`, `claimed_until`, `expires_at` (now + 2 days). Finished rows pruned after 14 days |

## 5. Rules

| Rule | Behavior |
|------|----------|
| Idempotency | `dedupe_key` is unique; editing a result does not notify again; the account that recorded the result is excluded |
| Leases | A claimed notice is leased for 2 minutes; a crashed sender's notices come back after that. `push_complete` does not check lease ownership, so a sender stalled past its lease can at worst cause one duplicate notice (the shared `tag` collapses it on the device) |
| Retries | Delays 1 min, 5 min, 30 min, 2 h; at most 5 attempts, then `failed` |
| Rate limit | At most 4 sent per hour per account; beyond that the notice is **skipped** (a late result notice is noise) |
| Quiet hours | Deferred to the end of the window in the account's time zone |
| Dead devices | HTTP 404/410 deletes the device; 10 consecutive errors delete it too |
| Expiry | A notice not delivered within 2 days expires |
| Trigger failure | Best effort: it never blocks recording a match |

## 6. Security

- **RLS and grants.** All three tables have RLS and no client grants. Client access is only through RPCs that use `auth.uid()`.
- **Definer functions** set `search_path` with `pg_temp` last (see [security-definer-functions.md](security-definer-functions.md)).
- **SSRF.** The endpoint host is allow-listed in the database (check constraint) and again in the sender before each request.
- **Sender role.** `fulbo_push_sender` is `NOLOGIN NOINHERIT`, can execute only 4 functions (`push_claim_batch`, `push_complete`, `push_record_delivery`, `push_prune`), has no table privileges and no access to the `auth` schema. The SQL suite `supabase/tests/push_notifications.sql` asserts this.
- **Payload** holds only what Mi ficha already shows. Logs never include endpoints, keys or user ids.
- **Lifecycle.** Sign-out removes the device (server row and browser subscription, with a 3 s cap so a stuck service worker cannot block sign-out). Account deletion cascades. The device remembers which account opted in (`localStorage` key `fulbo-parejo-push-owner`); if another account signs in and finds a leftover subscription (for example, the previous sign-out cleanup did not finish), it unsubscribes it instead of adopting it, so nobody receives notices they did not opt in to. At the database level the endpoint belongs to the last account that registers it: endpoints are unguessable device secrets.
- **Notification target.** The service worker opens only same-origin relative paths; control characters, spaces and backslashes fall back to `/` (URL parsing strips tabs, so `/\t/host` would otherwise become `//host`).
- **`--allow-env` is unrestricted** in the sender: `web-push` loads `debug`, which enumerates `process.env`, and Deno only allows that with an unrestricted flag. Acceptable because the container holds only its own variables (database URL, VAPID keys, subject) and has no public route. Never attach shared or reference variables from other services to `push-sender`.

## 7. Setup (variable names only, never values)

1. **VAPID keys.** Generate once on a trusted machine: `npx web-push@4.0.0 generate-vapid-keys` (or add `--json`). Store the private key only as a Railway secret on the sender service. Never commit it.
2. **Web service (build variable):** `VITE_VAPID_PUBLIC_KEY` (public key).
3. **New Railway service `push-sender`**, built from `infra/railway/Dockerfile.push-sender`. Private only: no public domain, not routed by Caddy.

   | Variable | Notes |
   |----------|-------|
   | `PUSH_DATABASE_URL` | User `fulbo_push_sender` |
   | `VAPID_PUBLIC_KEY` | Same public key as the web build |
   | `VAPID_PRIVATE_KEY` | Secret |
   | `VAPID_SUBJECT` | `mailto:` or `https://` |
   | `PORT` | Optional |

   Healthcheck path: `/healthz`.
4. **Database credential.** The migration creates the role `NOLOGIN`. An operator gives it `LOGIN` and a password in a separate manual step (same pattern as `fulbo_match_proposal`), never with an admin, PostgREST or service-role credential.
5. **Deploy order:** (1) migration (migrations service; harmless alone), (2) role credential, (3) `push-sender` service, (4) web with `VITE_VAPID_PUBLIC_KEY` (without it the switch stays hidden). Like match-proposals, the sender is **not** deployed with the web service: each needs its own deploy.
6. **Rollback.** Stop the sender. Notices stay queued and expire after 2 days.
7. **Backup and restore.** The 3 tables are in the archive contract (`PUSH_TABLES`). A restore destination must already have the `NOLOGIN` role `fulbo_push_sender`, because function grants reference it. After a restore, re-run `grant usage on schema fulbo_parejo to fulbo_push_sender;`: schema ACLs of `fulbo_parejo` are recreated by the restorer, not restored. See [railway-stability.md](railway-stability.md).

## 8. Verification done

Observed locally:

- SQL suite `push_notifications.sql` plus 11 existing SQL suites pass on postgres:17 (RED before the migration: role missing).
- Infra Python tests: 47 OK (2 new archive tests were RED against the old contract).
- `ledger-checks.mjs` passes (all `fulbo_parejo` tables admitted).
- Vitest: 98 files, 641 tests. `npm run build` passes.
- Docker builds of `Dockerfile.push-sender` and `Dockerfile.web --target build`.
- Sender smoke against a throwaway Postgres: no-device notices skipped, LISTEN wake, `/healthz` 200.

**Not verified:** real delivery to FCM, Apple or Mozilla; the TWA on a device; iOS.

## 9. Limitations

- No UI yet for quiet hours or per-kind preferences (the RPCs exist).
- iOS works only for installed PWAs (16.4+).
- The TWA uses Chrome's web push (works in the browser profile). Android 13+ needs the notification permission prompt; TWA notification delegation is not configured.
- One sender instance is assumed. Leases make a second one safe, but it is unneeded.
- The rate limit counts sent notices at claim time.
- A notice dropped by quiet hours or rate limit is not batched into a digest.

## 10. Usage opportunities

Effort: S small, M medium, L large. Sample copy is Spanish (voseo), `title · body`.

### (a) Existing features

| Priority | Trigger | Recipient | Sample copy | Value | Effort | Notes |
|----------|---------|-----------|-------------|-------|--------|-------|
| 1 | Resultado cargado | Cuenta vinculada of the players who played | "Resultado cargado · Los Pibes" | Closes the loop, brings players to Mi ficha | Done | Reference trigger |
| 2 | Shared public match with kickoff (`public_matches.kickoff_date/kickoff_time`) and no result 3 h after kickoff | Propietario and Cuerpo técnico | "¿Cómo salió el partido? · Cargá el resultado del jueves para que las medias aprendan." | Feeds ratings; the roadmap's "aviso al organizador" | M | One reminder max; needs a scheduled enqueue job |
| 3 | `create_public_match` with kickoff | Linked accounts of the players in the lineup | "Ya están los equipos · Jueves 21 h en El Globito: jugás en Claro." | Players learn teams without WhatsApp | M | Only players with a linked account |
| 4 | Band change after a replay | Linked account | "¡Subiste a Crack! · Mirá tu nueva figurita." | Delight, return visits | M | Band only, never the number |
| 5 | `accept_player_link` | DT who created the link | "Ficha vinculada · Mati ya tiene su cuenta." | Confirms the link worked | S | Low volume |
| 6 | `accept_roster_invitation` | Propietario | "Nuevo acceso · Sofi se sumó al plantel." | Awareness of new access | S | Low volume |
| 7 | Role change, ownership transfer, access revoked | Affected account | "Cambió tu rol · Ahora sos Cuerpo técnico en Los Pibes." | Transparency on permissions | S | Low priority |

### (b) New features

| Priority | Trigger | Recipient | Sample copy | Value | Effort | Notes |
|----------|---------|-----------|-------------|-------|--------|-------|
| 1 | Confirmá si venís (Partido programado + RSVP), 24 h before | Linked players without an answer | "¿Venís el jueves? · Confirmá en un toque." | Fewer no-shows, the core of roadmap item 4 | L | One reminder max |
| 2 | Waitlist spot frees up | Next in line | "Se liberó un lugar · Jueves 21 h, ¿te sumás?" | Fills the match | M | Expires fast; high urgency |
| 3 | Faltan jugadores X h antes | Organizer | "Faltan 2 para el jueves · Todavía no confirmaron todos." | Avoids cancelled matches | M | Once per match |
| 4 | Partido cancelado or time change | Confirmed players | "Cambió el horario · Ahora es a las 22 h." | Prevents wasted trips | M | High urgency; may bypass quiet hours only if the match is within hours (decide when built) |
| 5 | Votá la figura del partido (opens after the result, closes in 24 h) | Players who played | "¿Quién fue la figura? · Votá antes de mañana." | Engagement, extra rating signal | L | Depends on the vote feature |
| 6 | Pago de la cancha pendiente | Players who owe | "Falta la cancha · Pasale $2.000 a Juan." | Convenience | L | Outside the core (roadmap) |

### Descartados (spam)

- Generic "volvé a la app" nudges.
- Every rating change.
- Weekly marketing digests.
- Notifying the account that did the action.

### Checklist for every new kind

- Add a `kind` value to the outbox check and its copy in `src/domain/pushMessages.ts`.
- Add a preference column and RPC field.
- Respect quiet hours and the hourly limit.
- Carry only data the recipient may already see.
