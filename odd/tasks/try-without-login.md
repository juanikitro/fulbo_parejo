# try-without-login

Objective: let a visitor build and use a local roster in production without an account, and ask for Google login only at value moments, migrating the local roster into the new account idempotently.
Branch: `juanikitro/try-without-login` from `main` (`3973f49`). Delivery: local work-unit commits only (no push/PR/deploy). Runner: Vitest (`npm run test`, native Node 24 because Docker bind mounts of this worktree fail on this host), `npm run build`, SQL suite on disposable `postgres:17-alpine` (SQL piped over stdin, no bind mount).

## Specs

- **S1** "Probar sin login en producción: El modo demo ya existe (`src/lib/demoRepository.ts`), pero solo funciona en desarrollo. Se podría dejar armar el primer plantel sin cuenta y pedir login recién al guardar un resultado o compartir."
  - From `src/views/LandingPage.tsx` a visitor starts without an account: own local roster (starts empty, fast way to add players, optional sample roster), build balanced teams, see the field, edit players. Data persists in localStorage.
- **S2** Login with Google is requested only at value moments: saving a match result, sharing/inviting, creating more rosters. The prompt explains why and what is kept.
- **S3** After login, the local roster (players with their initial ratings, positions, visual identity) is migrated into a real roster of the new account, without duplicates on retry (idempotent); local data is cleared only after success. Handles: user already has rosters; migration failure (keep local data, retry).
- **S4** Production keeps Supabase configured; the anonymous mode never calls authenticated RPCs and needs no service key. Clear visual indicator that the roster is local/unsaved.
- **S5** Reuse `demoRepository` / `repository.ts` patterns; the dev demo mode (no Supabase env) keeps working unchanged.
- **S6** Unit tests for the repository selection, the migration mapping and idempotency; SQL tests only if a server function is needed (prefer existing RPCs/tables).

Assumptions (taken autonomously, recorded in L2):
- A1 "Compartir" gates roster sharing (invitations / access 🔗). The board "Compartir ↗" (WhatsApp text/image of the teams) stays available without login: it shows value and spreads the app; it never touches the server.
- A2 Migration imports initial ratings only (`base`, `prior_sd`; learned = base, rating_sd = prior), matching "players with their initial ratings". Local pairwise assessments are not carried over (no server evidence exists for them).
- A3 No new SQL function: import uses the existing `rosters`/`players` table inserts (RLS) with client-generated UUIDs and `ON CONFLICT (id) DO NOTHING`, so a retry cannot duplicate. A SQL contract test pins that path, including denial cases.
- A4 User without rosters → import runs automatically after login. User with rosters → ask: save as a new roster / discard local / decide later.
- A5 The pending match draft (teams, result) is not carried across the OAuth redirect; after login the roster is already there and teams are one click away.

## Tasks

| ID | Specs | Route | Status | Evidence |
|---|---|---|---|---|
| T1 | S4, S5, S6 | inline | todo | guest local repository + runtime repository selection + tests |
| T2 | S3, S6 | inline | todo | migration plan/journal/runner + repository import + unit tests + SQL contract test |
| T3 | S1, S2, S4 | inline | todo | landing CTA, guest app shell, quick start, login gate, banner |
| T4 | S3 | inline | todo | post-login import gate UI (auto / ask / failure + retry) |
| T5 | all | inline | todo | docs, full test + build, screenshots |

Route evidence: one feature with dependent units sharing `App.tsx`; no Writer-trigger reason (no parallel independent units), so the planner writes inline.

## Log

- **L1** (2026-12-11, user, verbatim) "Probar sin login en producción: El modo demo ya existe (`src/lib/demoRepository.ts`), pero solo funciona en desarrollo. Se podría dejar armar el primer plantel sin cuenta y pedir login recién al guardar un resultado o compartir. Por qué crece: el login antes de ver valor es donde más usuarios se pierden." Plus: "sobre 4. empeza su planificacion".
- **L2** (2026-12-11) Exploration: `repository.ts` picks the local backend once at import (`const demo = supabase ? null : createDemoRepository()`); `App` shows the landing whenever there is no session. Plan: make the local backend switchable at runtime for guest mode, reuse `createDemoRepository` with a separate storage key and an empty seed, gate value actions in `AuthenticatedApp`, import after login with a persisted journal. Assumptions A1–A5 above. Docker bind mounts fail on this host (`mkdir /run/desktop/mnt/host/c/Users/...: file exists`), so Node runs natively; Postgres runs in Docker fed over stdin.
