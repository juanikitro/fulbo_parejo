# Shared roster invitations and private proposals

An account invited as a player can build teams from active players in that roster without receiving ratings, match history, or any ability to change roster data. The same account can still manage another roster where it has a manager role.

| Role | Roster access |
| --- | --- |
| Owner | Reads and edits roster data, invites players and technical staff, changes or removes access, and can transfer ownership to technical staff. |
| Technical | Reads and edits roster data, sees who has access, and invites players. |
| Player | Sees an active-player catalog limited to ID, name, icon, color and primary position; submits a lineup and receives assignments only. |

The access dialog generates reusable WhatsApp invitations valid for three days. Existing Google sign-in and active roster selection still apply. Accepting an invitation does not overwrite an existing role. Removing access does not revoke other valid invitation links the account already holds.

## Privacy boundary

1. The browser resolves its role for the active roster. Only a manager session calls the existing full player and history loaders. Switching rosters or accounts clears role-scoped state; returning focus checks for role changes.
2. PostgreSQL removes both generations of permissive reader policies on player/match data. Managers retain direct authenticated reads and existing write checks. The proposal catalog RPC uses an explicit allowlist and the caller's database identity.
3. The proposal service verifies the Bearer credential against Auth's user endpoint. The private database function validates the verified account, exact roster, and 2–32 unique active IDs before exposing private inputs to the **service only**. It supplies selected-player chemistry history to the shared TypeScript matcher in a read-only connection; it does not persist anything.
4. The HTTP response contains `teamOne`, `teamTwo` and `unassigned` with IDs only. Side labels and order are canonicalized by opaque IDs, never rating. The browser joins this response to the catalog and displays names in catalog order. Assignments themselves necessarily reveal who was grouped together, not the ratings or rationale behind the proposal.

The new `match_proposal_private` schema must not be added to PostgREST. The migration creates `fulbo_match_proposal` without LOGIN, with no table grants and only the private input function executable. Before any future release, configure a dedicated credential for that role (not a Postgres admin, PostgREST or Supabase service-role credential) and a private service using `infra/railway/Dockerfile.match-proposals`. It reads `MATCH_PROPOSAL_DATABASE_URL` and `AUTH_USER_URL` (the private Auth user endpoint, such as `http://auth.railway.internal:9999/user`). The gateway routes only `/functions/v1/match-proposals` to the private service. Keep the migration, service, gateway and frontend coordinated; the frontend with the new path needs all three backend pieces. Restrict access to the service credential: the private SQL function trusts the actor ID supplied by the authenticated server.

## Verify with synthetic data

Run `npm test` and `npm run build` in the project. To apply the migration chain to disposable PostgreSQL and exercise the HTTP proposal service, run from the repository root on the local Docker Desktop Linux context:

```powershell
$project = 'fulbo-t4-' + [guid]::NewGuid().ToString('N').Substring(0, 10)
$compose = @('--context','desktop-linux','compose','-f','infra/test/roster-roles/compose.yml','-p',$project,'--profile','http')
docker @compose up -d --build --wait
$launch = $LASTEXITCODE
$owned = @(docker @compose ps -a -q | ForEach-Object { docker --context desktop-linux inspect --format '{{.Id}}' $_ })
try {
  if ($launch -ne 0) { throw 'Compose did not start successfully.' }
  node infra/test/roster-roles/checks.mjs $project green http
  if ($LASTEXITCODE -ne 0) { throw 'Roster role or HTTP check failed.' }
} finally {
  $current = @(docker @compose ps -a -q | ForEach-Object { docker --context desktop-linux inspect --format '{{.Id}}' $_ })
  if ($owned.Count -gt 0 -and (($owned | Sort-Object) -join ',') -eq (($current | Sort-Object) -join ',')) {
    docker @compose down --rmi local
    docker @compose ps -a -q
  }
}
```

The harness uses only synthetic accounts, no published ports, a non-persistent database and a stub Auth user endpoint. It checks manager permissions, a player who owns a separate roster, an outsider, invitation and role changes, old match RPC guards, schema grants, and an actual HTTP proposal response. For the database-only baseline, omit the `http` profile and final argument, start `db` only, and use `red` instead of `green`; the missing role projection is the expected failure. Real Auth, the deployed gateway, and signed-in desktop/mobile workflows still need integrated verification.

The integrated client confirms the roster role before choosing a loader and again before publishing the result. Account, roster and detected access changes discard existing drafts and manager-only data. The combined SQL harness checks rating and position changes through the manager RPC and confirms that restricted accounts cannot reset learning. The real HTTP service uses the shared position/chemistry matcher, but only publishes IDs in deterministic order. The browser never calls the manager loader for a roster already resolved as restricted.
