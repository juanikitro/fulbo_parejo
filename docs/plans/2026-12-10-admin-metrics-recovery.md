# Restore the aggregate admin dashboard on Railway

The signed-in application restores the lazy `#/admin` route and its read-only **Resumen** and **Uso** views. The header shortcut requires a positive server access response. A deep link does not grant access: the summary request independently verifies the authenticated user against `fulbo_parejo.admin_users` for every request. Roster ownership and technical membership do not grant that role.

## Boundary and metric definitions

- The browser uses only the current `/functions/v1/admin-metrics` gateway through the existing client. The summary queries only the necessary relational columns; Auth timestamps are projected to aggregate input immediately. Responses do not include names, emails, roster identifiers, invitation links, ratings, or raw server errors.
- Historical totals, period cohorts, and current statuses are labeled separately. Daily results use `match_results.recorded_at`, not the match edit timestamp. Missing performance evaluations are not “Normal”; absent denominators are not zero. Date boundaries are UTC; custom end dates are exclusive.
- The summary returns a redacted unavailable response if Auth exceeds 2,000 accounts, a relational projection exceeds 2,000 rows, or PostgREST applies a lower row cap. It will not report partial data as exact. There is no browser data cache and no response caching.
- Historical user, roster, match, and invitation drilldowns are not restored in the UI. The existing server actions were not opened or widened: they load the whole legacy dataset before pagination, including private fields. Restoring those views requires bounded, allowlisted queries and separately verified projections. Roster technical memberships are not a count of all invited accounts.

## Local verification

Run the focused Vitest tests, full `npm test`, and `npm run build`. To include the additional TSX render tests until the repository's default Vitest glob covers them, run the tests with a temporary Vitest config that uses the same Vite React plugin and includes `src/views/AdminPage.test.tsx`.

The disposable `infra/test/admin-metrics` fixture runs actual Caddy, Deno, GoTrue, PostgREST, and PostgreSQL. It uses a minimal synthetic schema, not a migration rehearsal. Use a unique local Compose project and loopback port, generate a one-time `ADMIN_TEST_SECRET` (at least 32 characters), and set `ADMIN_TEST_ANON` and `ADMIN_TEST_SERVICE` from `node checks.mjs key anon` and `node checks.mjs key service_role`. Start the fixture from the repository or an outside-worktree snapshot that preserves relative paths.

1. Wait until `/auth/v1/health` is ready on the fixture gateway, then run `node checks.mjs signup`.
2. Run `docker compose exec -T pg psql -U postgres -v ON_ERROR_STOP=1 -f /seed.sql` against that exact project. Run `node checks.mjs` on the host, using the fixture port and anonymous key.
3. Insert ten extra synthetic players for roster 1 (IDs 2–11, any names and creation dates). Run `node checks.mjs overflow` to verify the fixture's 10-row PostgREST cap cannot produce believable partial data.
4. Tear down only the fixture project when finished. Keep any generated credential inputs outside the worktree and never use deployed keys.

Before rollout, repeat the signed-in desktop/mobile check against the integrated local merge and independently verify the private-data boundary and deployed schema compatibility. No live operation is part of this change.

Observed on the isolated T6C candidate: Docker Vitest focused 16/16, full 58/58, separate TSX 2/2, Vite production build (separate admin chunk), and Deno type check. The synthetic gateway returned redacted 401/403 responses for 25 role/action combinations, a correct aggregate for a superadmin, and redacted 503 rather than truncated metrics. Legacy non-summary actions retained status and body across 16 baseline comparisons. Orca desktop and 390 px mobile verified shortcut entry, owner denial, period changes, Tab/Enter navigation, return to the app, and sign-out. The synthetic roster shell does not exercise the full integrated roster startup or invitation flow.
