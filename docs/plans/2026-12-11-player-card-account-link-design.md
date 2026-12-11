# Player card, linked player accounts and the single 1-100 scale

Three changes that build on each other:

1. **One rating scale (1-100).** Rosters still on the legacy 10-point scale are converted, and the 10-point code paths are gone.
2. **Cuenta vinculada.** A DT links a Jugador of the roster to a Google account. That account sees only its own player.
3. **Figurita.** A shareable player card: level band, streak, best partner and evolution. The DT sees it in the player detail; the linked player sees it in **Mi ficha**.

## Quick path

- **DT:** Plantel → tap a player → *Figurita* (share it as an image) and *Cuenta del jugador* → **Generar enlace** → send it by WhatsApp. When the player opens it and signs in with Google, the card shows "Vinculada". **Desvincular** removes the link.
- **Player:** open the link → sign in with Google → **Mi ficha**: the card, the evolution curve and the matches played. Nothing else of the roster.

## 1. The 1-100 scale (migration `20261211220000_hundred_point_rating_scale.sql`)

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

**Limitation.** A roster where every base and seed was at most 10 on purpose (a 100-point roster of very weak players) is treated as legacy, exactly as the model already treated it. The calibration harness still reads the `scale` field of old exports.

## 2. Cuenta vinculada (migration `20261211230000_player_accounts.sql`)

| Piece | Decision |
|-------|----------|
| Table | `fulbo_parejo.player_accounts(player_id pk, roster_id, user_id, invite_token_hash, invite_expires_at, created_by, created_at, linked_at)`. One row per player: a pending link (`user_id` NULL) or a linked account. Unique `(roster_id, user_id)`: one player per account per roster. Deleted with the player or the roster. |
| Access | RLS on and no grants: clients never touch the table. Everything goes through SECURITY DEFINER RPCs. |
| DT RPCs | `create_player_link(player)` returns a token valid for 3 days (a new link replaces a pending one; a linked player must be unlinked first). `list_player_accounts(roster)` returns status and the account's visible name. `unlink_player_account(player)`. All need `can_write_roster`. |
| Player RPCs | `accept_player_link(token)` links the signed-in account (reopening the same link is idempotent; another account gets an error). `list_my_players()` and `get_my_player_card(player)` return only players linked to `auth.uid()`. The linked account can also unlink itself. |
| What the player sees | Own name, identity, positions, own posterior (mean and σ, used for the band and the curve), and own completed matches: date, result, goal difference, own goals, own rating after, and the names and identities of teammates and rivals. Not other players' ratings, votes, roster management or other matches. Performance votes ("cómo jugó") stay with the DT. |
| Relation with Acceso al Plantel | Independent. Accepting a player link does **not** create roster access. An account that is also a Jugador (acceso) keeps its proposal view and additionally gets Mi ficha. |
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

## Verification

Filled in with observed results at the end of each task (see `odd/tasks/player-card-account-link.md`).
