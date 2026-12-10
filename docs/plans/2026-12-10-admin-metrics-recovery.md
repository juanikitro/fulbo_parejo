# Restore the aggregate admin dashboard on Railway

The signed-in application restores the lazy `#/admin` route and its read-only **Resumen** and **Uso** views. The header shortcut requires a positive server access response. A deep link does not grant access: the summary request independently verifies the authenticated user against `fulbo_parejo.admin_users` for every request. Roster ownership and technical membership do not grant that role.

## Boundary and metric definitions

- The browser uses only the current `/functions/v1/admin-metrics` gateway through the existing client. The summary queries only the necessary relational columns; Auth timestamps are projected to aggregate input immediately. Responses do not include names, emails, roster identifiers, invitation links, ratings, or raw server errors.
- Historical totals, period cohorts, and current statuses are labeled separately. Daily results use `match_results.recorded_at`, not the match edit timestamp. Missing performance evaluations are not “Normal”; absent denominators are not zero. Date boundaries are UTC; custom end dates are exclusive.
- The summary returns a redacted unavailable response if Auth exceeds 2,000 accounts, a relational projection exceeds 2,000 rows, or PostgREST applies a lower row cap. It will not report partial data as exact. There is no browser data cache and no response caching.
- The original overview intentionally did not reconnect the legacy drilldowns. See the bounded detail follow-up below for the restored views and explicit gaps; the legacy server operations are not used by the browser.

## Local verification

Run the focused Vitest tests, full `npm test`, and `npm run build`. To include the additional TSX render tests until the repository's default Vitest glob covers them, run the tests with a temporary Vitest config that uses the same Vite React plugin and includes `src/views/AdminPage.test.tsx`.

The disposable `infra/test/admin-metrics` fixture runs actual Caddy, Deno, GoTrue, PostgREST, and PostgreSQL. It uses a minimal synthetic schema, not a migration rehearsal. Use a unique local Compose project and loopback port, generate a one-time `ADMIN_TEST_SECRET` (at least 32 characters), and set `ADMIN_TEST_ANON` and `ADMIN_TEST_SERVICE` from `node checks.mjs key anon` and `node checks.mjs key service_role`. Start the fixture from the repository or an outside-worktree snapshot that preserves relative paths.

1. Wait until `/auth/v1/health` is ready on the fixture gateway, then run `node checks.mjs signup`.
2. Run `docker compose exec -T pg psql -U postgres -v ON_ERROR_STOP=1 -f /seed.sql` against that exact project. Run `node checks.mjs` on the host, using the fixture port and anonymous key.
3. Insert ten extra synthetic players for roster 1 (IDs 2–11, any names and creation dates). Run `node checks.mjs overflow` to verify the fixture's 10-row PostgREST cap cannot produce believable partial data.
4. Tear down only the fixture project when finished. Keep any generated credential inputs outside the worktree and never use deployed keys.

Before rollout, repeat the signed-in desktop/mobile check against the integrated local merge and independently verify the private-data boundary and deployed schema compatibility. No live operation is part of this change.

Observed on the isolated T6C candidate: Docker Vitest focused 16/16, full 58/58, separate TSX 2/2, Vite production build (separate admin chunk), and Deno type check. The synthetic gateway returned redacted 401/403 responses for 25 role/action combinations, a correct aggregate for a superadmin, and redacted 503 rather than truncated metrics. Legacy non-summary actions retained status and body across 16 baseline comparisons. Orca desktop and 390 px mobile verified shortcut entry, owner denial, period changes, Tab/Enter navigation, return to the app, and sign-out. The synthetic roster shell does not exercise the full integrated roster startup or invitation flow.

## Bounded detail follow-up

The historical dashboard at `c901dbd` included user, roster, match, and invitation lists; the first three exposed a detail panel. The UI now uses only `directory` and `directory-detail`. Each call independently checks the same global superadmin role. The legacy operations still use their original dispatch and projections and are not used by the UI. No invitation access token or link, authorization metadata, or full Auth user object is serialized.

| View | Restored | Deliberately unavailable |
| --- | --- | --- |
| Users | Identity and registration/last-sign-in; technical roster memberships in detail | Global email/name search has no filter in the existing paginated Auth API. The ownership uniqueness/index was dropped by `20260803183812_multiple_rosters.sql`; owned-roster lookup is not approximated by scanning or by showing the active roster. |
| Rosters | Name, owner, last update; technical staff, players and latest matches in detail | No exact cross-table activity counts or completion rates in rows. These require dedicated aggregates instead of loading each roster's full data. Technical staff is identified as such, not all invited accounts. |
| Matches | Period/status/scale/team size filters, result and margin; teams, positions, match Elo adjustment and evaluation | No text filter across roster/auth data. No player base or learned rating. |
| Invitations | Roster, creator, lifecycle dates and status filter | No token, link, recipient identity, or cross-source text filter. The historical UI had no separate invitation detail. |

History-scoped relational requests use ordered ranges of eight visible rows plus one lookahead, scoped details use parent IDs, and lookups chunk current-page IDs in groups of at most eight. Auth uses its own bounded server-side page or exact-ID lookup. The cap is 100 pages; the UI marks the cap rather than inferring a total. Relational roster ordering uses its primary key, not the historical unindexed update timestamp. The synthetic PostgREST row cap is ten. A short relational page is checked with a single-row probe so an unexpected lower server cap cannot silently skip records. Offsets are stable for unchanged data and are not a snapshot under concurrent writes.

For the follow-up fixture, run the base check first, then apply `psql -v ON_ERROR_STOP=1 -v directory=1 -f /seed.sql` against the same local fixture and run `node checks.mjs directory`. The fixture matches the affected UUID shapes and models `roster_access` plus the compatibility technical-only view; it is not proof of the merged migrations. To test summary overflow with UUIDs, use sequential UUID suffixes under the fixture prefix rather than numeric IDs.

Follow-up proof: RED was the old handler rejecting the new authorized action with HTTP 400. GREEN: Docker Vitest focused 19/19, full 61/61, separate TSX 2/2, Vite build, Deno check, 10 protected-action denials, 11 distinct roster rows across two server pages, minimized details, and 18 status/body comparisons against the prior candidate (including summary). Orca desktop/mobile verified the four list views, protected detail navigation, keyboard activation, and the owner denial with no directory UI. The directories also loaded while the overview was unavailable due to its aggregate cap.

## Current position codes

Player and match details display the shared position catalog (for example, `PO` is **Portero**, `DFC` is **Defensor central**). Historical general position names keep their existing labels. The aggregate retains its four wire keys: `PO` is goalkeeper; `DFI/DFC/DFD` are defenders; `MC/MD/MI` are midfielders; and `DC/EI/ED` are forwards. Absent or unknown codes count as without position so the four groups and that bucket account for every active player. Stored values, detail payloads, and access checks are unchanged.

The synthetic default seed pairs `PO/DFC/MC/DC` with an older code in each group. It yielded one instead of two per group before the fix; afterward all four groups return two, plus two unclassified values. To exercise all current codes, run `psql -v ON_ERROR_STOP=1 -v positions_wide=1 -f /seed.sql` after the default seed, then run `node checks.mjs positions-wide` against that same local fixture before applying the directory-only records. The second pass expects counts of 1/3/3/3. The React render checks verify actual detail labels, including legacy and unrecognized codes.
