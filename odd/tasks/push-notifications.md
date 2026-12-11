# Push notifications backend (Web Push)

Objective: Web Push backend (subscriptions, preferences, outbox, VAPID sender service), minimal client opt-in, one reference trigger end to end, and a usage-opportunities document. Branch `codex/push-notifications` (worktree `C:/Users/Juanito/Repos/worktrees/fulbo-matchmaking/push-notifications`) from `origin/main` f3bf43b. Delivery: local work-unit commits only (no push/PR/deploy). Runner: Vitest (`npx vitest run`), `npm run build`, SQL suites on disposable `postgres:17-alpine` (bootstrap `infra/test/roster-roles/bootstrap.sql` + full migration chain), `infra/railway/test_*.py` in `python:3.12-slim`, `docker build` of new/changed Dockerfiles.

## Specs

- S1 (user request, verbatim): "Crea un agente que cree el backend para las notificaciones push y que proponga distintas oportunidades para usarlas (tanto de funcionalidades existentes como nuevas)"
- S2 Backend: subscription storage (table + RLS, several devices per account, cleanup on 404/410), authenticated subscribe/unsubscribe RPCs, a VAPID sender service (standard Web Push, PWA and Chrome-backed TWA), server-side event trigger, per-account preferences/opt-out with quiet hours, rate limiting and idempotency.
- S3 Minimal client: `push` and `notificationclick` handlers in `public/sw.js`, a subscribe/unsubscribe helper module, one opt-in toggle in an existing settings place (`AccountDialog`). Permission is requested only from a user gesture.
- S4 One reference trigger end to end (chosen: result recorded -> linked player accounts of the participants).
- S5 `docs/push-notifications.md`: architecture, data model, security, VAPID key generation, Railway env var names (never values), deploy steps, limitations, prioritized usage opportunities split into existing and new features (trigger, recipient, Spanish sample copy, value, effort), no spammy uses, opt-out and quiet hours respected.
- Assumption A1: no push, PR, deploy, Railway or real database access; no real secrets.
- Assumption A2: new tables live in `fulbo_parejo` so the backup archive contract keeps working (`PUSH_TABLES` added like `PLAYER_ACCOUNT_TABLES`); the sender uses a dedicated NOLOGIN role `fulbo_push_sender` like `fulbo_match_proposal`.

## Tasks

| ID | Specs | Route | Status | Commit |
|----|-------|-------|--------|--------|
| T1 | S2, S4 (data, RLS, RPCs, trigger, archive contract) | planner inline (high risk: items 1, 2, 3, 5) | done | 3bd41a8 |
| T2 | S2 (domain policy + sender service + Dockerfile) | delegated writer (parallel with T3) | done | 6d8c82e |
| T3 | S3 (sw.js handlers, client helper, AccountDialog toggle, web build arg) | delegated writer (parallel with T2); App.tsx wiring by planner | done | dfb3419 |
| T4 | S5 (docs) | delegated writer | done | a34955b |
| T5 | S1-S5 independent verification + fixes | sonnet verifier; fixes by planner (item 2) | done | see L5 |

## Log

- L1 (2026-12-11, user): "Crea un agente que cree el backend para las notificaciones push y que proponga distintas oportunidades para usarlas (tanto de funcionalidades existentes como nuevas)"
- L2: route evidence. T2 and T3 are independent units with disjoint surfaces (infra + `src/domain` vs `public/sw.js` + `src/lib` + `src/views`), several files each: parallel writers. T1 is written by the planner (migration, RLS, definer functions, new DB role). Reference trigger: `match_results` insert. Reason: it is the only existing event that concerns someone who is not in the app at that moment (the Cuenta vinculada sees the result in Mi ficha), it already exists end to end, and the roadmap asks what the player gains. Matches are recorded with their result in one RPC, so "teams ready" has no separate event yet.
- L3: T1 evidence. RED: `push_notifications.sql` failed (`role "fulbo_push_sender" does not exist`); archive tests RED against the old contract (2 errors). GREEN: push suite + 11 existing SQL suites on postgres:17 (two old data backfill migrations fail on an empty DB at baseline too; `hundred_point_scale` and `match_history_substitutions` need their fixtures, same as baseline); infra Python 47 OK (python:3.12-slim + boto3/cryptography/curl); `ledger-checks.mjs` PASS (all fulbo_parejo tables admitted). Decision: tables and sender functions in `fulbo_parejo` (keeps the archive/restore contract), sender role limited to 4 functions (asserted by the suite).
- L4: T2/T3 writers: Vitest 98 files / 641 tests, build, `docker build` of `Dockerfile.push-sender` and `Dockerfile.web --target build`; sender smoke on a throwaway Postgres (no-device notices skipped, LISTEN wake, /healthz 200). `web-push` needs `import * as` and unrestricted `--allow-env` under Deno. Planner wired `syncPushSubscription` on sign-in and added sign-out cleanup in `App.tsx`; fixed the sender so shutdown waits for the in-flight drain. Real delivery to FCM/Apple/Mozilla not exercised.
- L5: independent verifier: S1, S2, S4, S5 PASS; S3 PARTIAL; no blockers. Fixed by planner (RED then GREEN, Vitest 647): N1 open redirect in `sw.js` (`/\t/evil` parsed to `//evil`), N2 `serviceWorker.ready` without timeout (now 5 s), N3 a leftover subscription could be adopted by another account (now per-device owner; mismatch unsubscribes). Documented, not changed: N4 `push_complete` lease ownership (worst case one duplicate, collapsed by tag), N5 endpoint takeover needs the endpoint secret, N6 never attach shared variables to the sender.
