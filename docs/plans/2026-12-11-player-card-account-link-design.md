# Player card, linked player accounts and the single 1-100 scale

Three changes that build on each other:

1. **One rating scale (1-100).** Rosters still on the legacy 10-point scale are converted, and the 10-point code paths are gone.
2. **Cuenta vinculada.** A DT links a Jugador of the roster to a Google account. That account sees only its own player.
3. **Figurita.** A shareable player card: level band, streak, best partner and evolution. The DT sees it in the player detail; the linked player sees it in **Mi ficha**.

## Quick path

- **DT:** Plantel → tap a player → *Figurita* (share it as an image) and *Cuenta del jugador* → **Generar enlace** → send it by WhatsApp. When the player opens it and signs in with Google, the card shows "Vinculada". **Desvincular** removes the link.
- **Player:** open the link → sign in with Google → **Mi ficha**: the card, the evolution curve and the matches played. Nothing else of the roster.

## 1. The 1-100 scale (migration `20261212110000_hundred_point_rating_scale.sql`)

**Why it is exact.** Every rating-sized constant of the model is multiplied by `f = roster_rating_scale / 100`. Goals per point is `0.15 / f`; drift, vote step, vote noise, assessment noise, guest σ and the default σ₀ are all `× f`. Multiplying every stored rating-sized value by 10 and setting `f = 1` is a change of units. The replay therefore gives the old posterior × 10, up to the stored rounding, and the order of players (what the matchmaking uses) does not change.

| Piece | Decision |
|-------|----------|
| Legacy roster | The old `roster_rating_scale` criterion: it has players and every base and seed is at most 10. Exactly what the model believed. |
| Converted values (× 10) | `players`: base, learned, seed, prior σ (capped at its 100 limit; NULL stays NULL), σ. `match_participants`: offset, rating after, σ after. `player_rating_events`: base before/after, assessed rating. |
| Not converted | `player_elo_backup` and `match_participant_elo_backup`: historical snapshots of the Elo era, kept as they were. |
| Matches | Every `matches.rating_scale` becomes 100; default 100; check `rating_scale = 100`. The column stays because admin metrics read it. |
| Server scale | `roster_rating_scale()` keeps its name and signature but returns 100. The model code keeps one shape and its digest changes, so old snapshots are never resumed. `record_match` and `record_match_with_guests` no longer infer a scale per match: the one statement is patched in place, and the migration fails if the body is not the expected one. |
| Replay | Every roster is replayed in full at the end. Converted rosters get their posterior in the new units; the others recompute the values they already store. |
| Idempotent | A converted roster is marked with `rosters.rating_scale_upgraded_at` and never converted again. The patches are skipped once applied. The test suite applies the migration twice. |
| Rollback | Manual: on marked rosters divide the same columns by 10, restore the previous `roster_rating_scale` body and replay. No backup table, so the archive contract is unchanged by this step. A Railway backup before the migration is still the main safety net. |
| Client | `RATING_SCALE = 100` and `RATING_MIN = 1` replace `inferRatingScale`. Inputs accept 1–100. The dead Elo helpers (`expectedScore`, `applyEloResult`) are removed. The demo seed is on 100 points, and a demo roster saved on 10 points in the browser is converted on load with the same criterion. |
| Database check | `players.base_rating` keeps its 0–100 check, so no existing row is rejected. Only the inputs start at 1. |

### Deploy order (backward compatible)

1. **Back up**, then apply the migration. The client already deployed keeps working: it infers 100 points as soon as a player is above 10, which every converted roster is.
2. **Deploy the client.** It assumes 100 points.

The other order would show a legacy roster with 100-point labels and input limits until the migration runs, so the migration goes first.

**Stale tabs during the rollout.** A tab opened before the migration may still hold a converted roster in 10-point units. Matches are safe: the server ignores the client's scale and replays with 100 points. A new or edited base rating from that tab would be a 1–10 number. The migration therefore adds a trigger (`guard_converted_roster_base_rating`): for 14 days after a roster was converted, a base rating of 10 or less written to it (a new player, or a changed base) is refused with "Las medias ahora van de 1 a 100. Recargá la página y cargá la media de nuevo." A rewrite of an unchanged base passes, rosters never on 10 points are not affected, and the guard is off after the window. A brand-new empty roster is not at risk: the old client already used 100 points for a roster without players. The trade-off: during the window, a DT who really wants a base of 10 or less in a converted roster is refused too.

**Limitation.** A roster where every base and seed was at most 10 on purpose (a 100-point roster of very weak players) is treated as legacy, exactly as the model already treated it. The calibration harness still reads the `scale` field of old exports.

## 2. Cuenta vinculada (migration `20261212120000_player_accounts.sql`)

| Piece | Decision |
|-------|----------|
| Table | `fulbo_parejo.player_accounts(player_id pk, roster_id, user_id, invite_token_hash, invite_expires_at, created_by, created_at, linked_at)`. One row per player: a pending link (`user_id` NULL) or a linked account. Unique `(roster_id, user_id)`: one player per account per roster. Deleted with the player or the roster. |
| Access | RLS on and no grants: clients never touch the table. Everything goes through SECURITY DEFINER RPCs. |
| DT RPCs | `create_player_link(player)` returns a token valid for 3 days (a new link replaces a pending one; a linked player must be unlinked first). `list_player_accounts(roster)` returns status and the account's visible name. `unlink_player_account(player)`. All need `can_write_roster`. |
| Player RPCs | `accept_player_link(token)` links the signed-in account (reopening the same link is idempotent; another account gets an error). `list_my_players()` and `get_my_player_card(player)` return only players linked to `auth.uid()`. The linked account can also unlink itself. |
| What the player sees | Own name, identity, positions, the **lower bound of the level band** (`levelBandFrom`: 1, 40, 50 … 90, never the rating), the evolution as a **0–100 shape** (rating after each match rescaled between its own minimum and maximum), and own completed matches: date, result, goal difference, own goals, and the names and identities of teammates and rivals. No σ, no rating after a match and no offset: offsets carry the DT's performance votes. Not other players' ratings, votes, roster management or other matches. |
| Function hardening | Every SECURITY DEFINER function of this branch sets `search_path = fulbo_parejo, pg_temp`. Without `pg_temp` last, Postgres searches the caller's temp schema first, and an account could shadow `player_accounts` with a temp table and read another player's card. |
| Relation with Acceso al Plantel | Since `20261212140000_player_link_grants_player_role` (2026-12-11), accepting a player link also makes the account a **Jugador** of the roster when it has no access yet: it plans matches through the private proposal (names, icons and positions only), cannot save matches and reads no ratings. The owner and a Cuerpo técnico keep their role; linking only adds Mi ficha. `roster_access.granted_by_player_link` marks access that exists only because of the link: unlinking (by the DT or the player) or deleting the player removes it through the `player_accounts_revoke_link_access` trigger. Accepting a roster invitation or an owner role change clears the marker, so that access stays. Removing the Jugador access from Acceso al Plantel keeps the link and Mi ficha. Accounts linked before the migration were backfilled. Tests: `supabase/tests/player_link_roster_role.sql` (run after its fixture). |
| Archive | `player_accounts` joins the strict backup contract like `match_guests`: timeline generation only, with data and RLS. |

The token is stored as a SHA-256 hash, like roster invitations. The link URL is `/?ficha=<token>`; it survives the Google redirect the same way `?invite=` does.

## 3. Figurita

| Piece | Decision |
|-------|----------|
| Level | A band, never the number: 1–39 Potrero, 40–49 Picado, 50–59 Titular, 60–69 Figura, 70–79 Crack, 80–89 Ídolo, 90–100 Leyenda. |
| Streak | The latest run of equal results ("3 victorias seguidas"). |
| Best partner | The teammate with the best chemistry score (`chemistryPairsFromHistory`), among pairs that shared at least 2 matches. |
| Evolution | A sparkline of the rating after each match, without axis values. |
| Export | A 1080 × 1350 canvas PNG shared through the native share sheet, or downloaded, as the match share does. |
| Where | The DT sees it at the top of the player detail (`PlayerDetail` `card` slot). The linked player sees it in Mi ficha, built from `get_my_player_card` only: chemistry from their own matches holds every pair they are in. |
| Code | `src/domain/playerCard.ts` (band, streak, best partner, model), `src/lib/playerCardShare.ts` (text, sparkline, canvas, share), `src/views/PlayerCard.tsx`. |

The card keeps its pitch-green sticker look in both themes, framed in the player's colour, so the screen matches the exported image.

## Verification

All SQL suites run on a disposable `postgres:17-alpine` with the full migration chain (the T1 fixture is loaded right before `20261212110000`, which is then applied twice).

- [x] **T1** `supabase/tests/hundred_point_scale.sql` with `hundred_point_scale_fixture.sql`: a 10-point roster and a 100-point roster with every timeline item (margins, votes, a guest match, a base edit, a reset, an assessment) recorded through the real RPCs before the migration.
  - Legacy roster: every rating-sized value equals 10 × the old one (means within 1e-5; σ and per-match means within the old 4-decimal rounding × 10, 0.0011). No value appears or disappears.
  - 100-point roster: unchanged (≤ 1e-6). Player order by learned rating unchanged in every roster.
  - Every match is on scale 100; only the converted roster is marked; snapshots carry the new model digest.
  - After the migration, a roster of players rated 6 and 8 replays with σ₀ 10 (not 1), `record_match` and `record_match_with_guests` store 100, and an assessment may target 90.
  - No function in `fulbo_parejo` still contains `then 100 else 10`.
  - RED: without the migration the suite fails ("legacy values are not ×10").
  - The other suites still pass. `rating_timeline.sql` asserted the removed 10-point inference; it now asserts 100.
- [x] **T1** Vitest: the swap tolerance is 15 points even when every rating is at most 10 (RED before), the same teams before and after a ×10 conversion, 1–100 input parsing, and the conversion of a demo roster saved on 10 points.
- [x] **T2** `supabase/tests/player_accounts.sql`:
  - Only managers create links; not for an archived or a foreign player; a Jugador (acceso) or an outsider is refused.
  - Accepting links the account; reopening is idempotent; another account, a second player in the same roster, an expired or a replaced link are refused.
  - The linked account gets its card (band floor, a 0–100 evolution of two points, two matches, guests as names) and is denied everything else: another player's card, every match table (0 rows), `player_accounts` and `player_rating_events` (permission denied), roster role, catalog, roster access and link management.
  - Other people inside the card carry only `id`, `name`, `icon`, `color` (or `guest`); no other player's rating or any vote is in the JSON.
  - Self-unlink, DT unlink, relink, and cascade on player delete. `anon` has no execute grant and no schema usage; RLS on, no table grants.
  - RED: without the migration it fails (`create_player_link` does not exist). It also caught a NULL-comparison hole in `unlink_player_account` that let anyone cancel a pending link; fixed before commit.
- [x] **T2** Backup contract: `test_restore.py` and `test_backup.py` admit `player_accounts` with data and RLS and reject it otherwise (RED: 2 errors before). 37 tests OK with `test_migrate.py`, in `python:3.12-slim`.
- [ ] `infra/test/migration-runner/ledger-checks.mjs` was not run (it needs the migrations image built locally).
- [x] **T3** Vitest: band edges, streak, best partner (two shared matches, positive score), card model, share text without the exact rating, sparkline geometry, file name, the card markup (no exact rating), and my own figurita from the RPC card. 274 tests pass; `npm run build` passes.
- [x] **Browser (demo mode, Orca's browser, 1440×900 and 390×844):** DT player detail with the figurita and the linked/unlinked account section, the share button (downloads `figurita-santi.png` and copies the text where the share sheet is missing), Mi ficha, the squad header link, the 1–100 player form. Keyboard: Tab from the close button reaches Compartir figurita, Reiniciar media and Desvincular cuenta with a visible focus ring; focus stays on the share button while the image is built. No console errors.
  - Found and fixed in the browser: the Ir a planteles text button was squeezed into a 42px icon square (desktop) and overlapped the icons on phones.
- [x] **Correction (independent verification).**
  - Temp-table shadowing: `player_accounts.sql` creates `pg_temp.player_accounts` as an outsider with a row for another player; `list_my_players`, `get_my_player_card` and `unlink_player_account` ignore it. RED: with the migration minus `pg_temp`, the test fails ("a temp table shadowed player_accounts in list_my_players").
  - Band only: the card's keys are whitelisted (no `learnedRating`, `ratingSd`, `ratingAfter`, `ratingSdAfter`, `offset`); the evolution is integers 0–100 with min 0 and max 100; no exact learned rating, rating after or offset of the player appears in the JSON. RED on the previous migration.
  - Rollout guard: `hundred_point_scale.sql` section 9 (refused insert and edit of a 1–10 base in a converted roster; 100-point values, unchanged bases, never-converted rosters and the end of the window pass). RED before the trigger.
  - All 9 SQL suites pass on the full chain (the scale migration applied twice); backup/restore/migrate 37 OK; Vitest 276; build. `test_migrations_ready.py` fails one web-gate fixture in a `python:3.12-slim` container, identically on `main` (environment, not this change).
- [ ] The design-taste-frontend finish gate was not run (the task forbids its headless browser); the visual check was the browser pass above.

## Limitations

- The DT figurita shows the full history and chemistry the DT already sees; the linked player's figurita is computed from their own card, so both show the same band, streak and partner.
- The linked player's figurita and the DT's show the same band, streak and partner; the curve has the same shape (the player's is rescaled to 0–100).
- Demo mode: linking, accepting and unlinking answer "No disponible en modo demo"; Santi is pre-linked to the demo account. The demo Historial tab stays empty (only player history and chemistry use the demo matches).
- `ledger-checks.mjs` was not run (above).
