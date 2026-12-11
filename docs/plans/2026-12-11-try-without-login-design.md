# Try without login

Visitors can now build their first roster in production without an account. Google login is asked for only when the next step needs the server: saving a match result, sharing the roster (invitations and access) or creating more rosters. After login, the local roster moves into the new account once, without duplicates, and the browser copy is deleted only after the server confirms it.

Why: asking for a login before the visitor sees any value is where most visitors leave.

## Quick path

1. On the landing, **Probar sin cuenta** opens the app with an empty local roster ("Plantel de prueba").
2. **Arrancá tu plantel** adds players from a list of names (one per line or separated by commas) or loads the sample roster. Players can be edited one by one with the usual editor.
3. Call up players, **Armar equipos**, see the board and share it to WhatsApp, exactly as with an account.
4. **Ganó Claro / Empate / Ganó Oscuro**, the 🔗 access button or **Crear plantel** open the login prompt. It explains why login is needed and what is kept.
5. After Google login the roster is saved in the account and opens as the active roster.

A banner under the header says the roster is local and unsaved, with **Guardar en mi cuenta** and **Salir del modo prueba** (the local roster stays in this browser).

## Design

| Piece | Decision |
|-------|----------|
| Local backend | `createDemoRepository` gained options: storage key, empty seed, roster name. Guest mode uses `fulbo-parejo:guest-roster`, separate from the dev demo key, so the dev demo (no Supabase env) is unchanged. |
| Backend selection | `repository.ts` keeps one `local` backend that every function checks first. It is fixed to the dev demo when Supabase is not configured; otherwise `setGuestRepository()` switches it on for guest mode and off when a session appears. With the guest backend active, no repository call reaches Supabase. |
| Guest flag | `fulbo-parejo:guest-mode` in localStorage keeps a reload inside guest mode. Leaving guest mode clears the flag, not the roster. |
| Login gate | `LoginGateDialog` with a reason (`result`, `share`, `roster`, `save`). Before redirecting to Google it records the intent to import. |
| Import | `guestImport.ts`: a journal `{ userId, rosterId, rosterName, players: [{ localId, remoteId }] }` is written to localStorage **before** any network call. Ids are random UUIDs created on the client. `importGuestRoster` upserts the roster and then all players in one request with `ON CONFLICT (id) DO NOTHING`, and verifies the count. A retry reuses the same ids, so it can never create a second roster or duplicate players. Local data and the journal are cleared only after the verification. |
| Server | No new SQL function or migration. The existing RLS on `rosters` (owner only) and `players` (`can_write_roster`) already authorizes these inserts. `supabase/tests/guest_roster_import.sql` pins the contract, including denial cases. |
| Existing rosters | No rosters: import automatically. With rosters: ask "Guardar como plantel nuevo" / "Descartar" / "Ahora no" (the latter keeps the local roster for a later login). |
| Failure | The import screen shows the error with **Reintentar** (same journal) and **Seguir sin guardar** (keeps local data and opens the account). |

### What is migrated

Per player: name, base rating as initial rating (`learned = elo_seed = base`), prior uncertainty (`prior_sd`, `rating_sd = prior_sd`), preferred and secondary positions, icon, color and archived state. Local pairwise assessments are not migrated: they have no server evidence and the rating replay would ignore them.

## Security

- Guest mode creates no Supabase session and calls no RPC or table: the repository routes everything to localStorage. Login and import use the public (publishable) key and the user's own session, like every other write. No service key is involved.
- A crafted import can only insert rows the existing RLS already allows the user to insert by hand. `ON CONFLICT DO NOTHING` on another user's id changes nothing and returns nothing.

## Verification

- Vitest: guest repository (empty seed, sample load, clear, isolation from the dev demo key), backend selection (guest → no Supabase call; off → Supabase), import mapping, journal reuse, idempotent retry after a failure, data cleared only after success, different account → new journal.
- SQL (`supabase/tests/guest_roster_import.sql`, Postgres 17 with the full migration chain): owner inserts roster and players with client ids twice without duplicates; another account cannot insert into that roster or as that owner; `anon` cannot insert.
- Browser: landing, guest quick start, sample roster, teams and board, login prompt, import failure screen; desktop and mobile.

## Limitations

- The match being built when the visitor hits the login prompt (teams, result draft) is not carried across the Google redirect; the roster is.
- The local roster lives in one browser. Clearing site data loses it, as with any local-only data.
- If a retry happens from another device, that device has no journal and cannot finish the import; the roster may stay partially imported until the original browser retries.
