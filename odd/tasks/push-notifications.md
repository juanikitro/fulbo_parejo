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
| T1 | S2, S4 (data, RLS, RPCs, trigger, archive contract) | planner inline (high risk: items 1, 2, 3, 5) | pending | |
| T2 | S2 (domain policy + sender service + Dockerfile) | delegated writer (parallel with T3) | pending | |
| T3 | S3 (sw.js handlers, client helper, AccountDialog toggle, web build arg) | delegated writer (parallel with T2) | pending | |
| T4 | S5 (docs) | delegated writer | pending | |
| T5 | S1-S5 independent verification | sonnet verifier | pending | |

## Log

- L1 (2026-12-11, user): "Crea un agente que cree el backend para las notificaciones push y que proponga distintas oportunidades para usarlas (tanto de funcionalidades existentes como nuevas)"
- L2: route evidence. T2 and T3 are independent units with disjoint surfaces (infra + `src/domain` vs `public/sw.js` + `src/lib` + `src/views`), several files each: parallel writers. T1 is written by the planner (migration, RLS, definer functions, new DB role). Reference trigger: `match_results` insert. Reason: it is the only existing event that concerns someone who is not in the app at that moment (the Cuenta vinculada sees the result in Mi ficha), it already exists end to end, and the roadmap asks what the player gains. Matches are recorded with their result in one RPC, so "teams ready" has no separate event yet.
