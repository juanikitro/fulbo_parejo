# Run a synthetic release journey against the real local Data API

Use this fixture for one **local Git commit** that already contains the T4 files in `infra/test/roster-roles/` and the Railway proposal service. It serves the compiled app through loopback Caddy, forwards API routes through the **candidate's Caddy API config**, applies the candidate's ordered migrations to PostgreSQL 17, and uses real PostgREST plus the candidate's private proposal and admin metrics services. Only Auth is synthetic.

## Start and stop

From the worktree with this harness, use Node 24, Git, `tar`, and Docker Compose on the existing `desktop-linux` context. Required local images: `postgres:17-alpine`, `node:24-bookworm`, `postgrest/postgrest:v12.2.12`, `caddy:2.10.2-alpine`, `denoland/deno:2.9.8`. Caddy and Deno follow the repository Dockerfiles; PostgreSQL follows the T4 major. PostgREST pins the local v12 fixture version, not a claim about production. Its [v12.2.12 configuration](https://github.com/postgrest/postgrest/blob/v12.2.12/docs/references/configuration.rst) and fixture behavior were checked.

```powershell
# Replace with the full, already-integrated local commit SHA:
node infra/test/release-e2e/checks.mjs <full-local-sha> --smoke
node infra/test/release-e2e/checks.mjs <full-local-sha> --browser
```

- `--smoke` compiles, applies migrations, verifies the real HTTP roles and the proposal payload, and tears down. It does not execute JavaScript in a browser.
- `--browser` does the same checks, then prints a loopback URL and waits in an **interactive terminal**. In Orca open your own tab to the printed `/__fixture` URL. After testing, sign out, close only your tabs, and press Enter in the runner to tear down. Open the app root and choose its sign-in button when exercising the app's handoff to the **synthetic** actor picker (including local invitation navigation).
- Before the final integration, test just the T6C metrics handler on the T4 schema and gateway: append `--metrics-ref c15965d3a1ca6abc5740947f5cef5f07b39ebefc` to the smoke command using T4 as its source SHA. This overlays only the handler file in scratch, not the UI, and skips directory checks. Omit it when testing the integrated SHA.
- The build uses a clean `git archive`, so uncommitted candidate files, real configuration, and user `.env` files are not mounted. Dependency setup may download public npm packages; runtime data services have no public routing. Synthetic DB passwords, actor tokens, and gateway keys are unique to the run; do not copy or screenshot any tokens, redirect fragments, request headers or browser storage.
- Only web Caddy gets an ephemeral `127.0.0.1` binding. The API, actor issuer, PostgreSQL, PostgREST, proposal and metrics services are unexposed; Railway hostnames are private Docker aliases, not host DNS changes. Database connections use SCRAM. The issuer compares form POST origins to the loopback host and only redirects to the local root. Its synthetic user list requires the per-run service token through the private API; the web gateway blocks `/auth/v1/admin/*` and the app build never receives the service token. Do not run this fixture on any shared or remote Docker context.
- A scratch ownership ledger lists the context, full container/network IDs and temporary images. The runner removes and checks those resources on exit. If the terminal or runner is killed ungracefully, recover only the exact matching IDs from that ledger in `desktop-linux` after verifying the owner's labels and that the runner is no longer using them. Do not prune Docker, close shared tabs, or use an unrelated project's resources.

## Actors and evidence

| Actor | What to observe in Orca |
|---|---|
| **owner** | First roster has active players, an archived player and a historical match. Edit and reset a rating, edit prior history, inspect statistics and chemistry; use three seeded goalkeepers, a guest, and fixed sides on the integrated candidate. Also exercise create/rename/switch. |
| **technical** | First roster ratings and history are visible; verify the allowed DT edit and player invitation, then contrast with the basic actor. |
| **player** | First roster: proposal only, no ratings, history or writes; second roster: owner rights. Caddy response checks pin the catalog and proposal allowlists. |
| **outsider** | No first-roster access. The actor may get a personal workspace in the app; that does not grant first-roster access. The private first-roster proposal is denied. |
| **superadmin** | Select the distinct synthetic administrator, open the admin view and choose the historical period. Before any browser writes, expect 5 registered users, 2 rosters, 8 active players and 1 completed match. In Planteles, open First roster and check its owner and technical staff labels. Sign out and repeat as **owner** to verify that roster ownership does not grant admin access. |

Verify the final candidate in desktop and mobile (reapply mobile viewport after navigation), and before changing actors check keyboard focus and sign out. Put one PNG per touched screen in session scratch, label each with the actor and viewport, and do not save an auth redirect. Use a fresh fixture for mutations that would invalidate later scenarios.

## What this does not prove

- No external OAuth, real account, production endpoint, native Safari install or external share-preview cache. Browser synthetic sessions do not validate real Auth behavior or server-side JWT revocation; the local short-lived PostgREST JWT remains verifiable until expiry even after the synthetic issuer invalidates its session.
- The admin service consumes only a private, synthetic Auth user list and known-user lookups plus local PostgREST rows. A missing synthetic user returns JSON 404. Both Auth routes require the same bearer and API key; neither route is accessible through the web gateway. The migration's historical identity is replaced with the T4 synthetic superadmin UUID; the original account is never contacted. The HTTP smoke verifies admin denials, aggregates and directory list/detail, not the integrated admin screen.
- Preparation smoke covers the selected source only. Rerun on the final integrated SHA; add archive/restore verification, CI and staging/release gates separately. No migration or deployment to a real environment is implied.

Preparation evidence: T4 reference `6cd7d39460e02519b37cb32514f4017cdc11bced` compiled, applied 23 migrations, and passed the roster/proposal gateway smoke. Orca's desktop picker accepted keyboard sign-in; the same actor switched from the roster it owns to a shared roster, generated a two-player proposal in the mobile viewport without management tabs, and signed out. The legacy metrics handler allowed the synthetic administrator's access check but returned 500 for summary against these migrations; the T6C handler overlay passed the same suite, including admin denials and the expected aggregate. Neither run was the final integrated journey.
