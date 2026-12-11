# Results of matches with guests

Managers (Propietario and Cuerpo técnico) can now record the official result of a mixed match: roster players plus temporary guests. Before this change the app could build and share these matches, but `record_match` only accepted roster players, so the result could not be saved.

## Quick path

1. In **Nuevo partido**, call up players, add guests by name and build the teams.
2. In **3 · Resultado**, pick the winner or a draw. The editor shows roster players with the performance vote and an optional goals field. Guests show only an optional goals field and the label "Invitado".
3. Save. The match appears in **Historial** with an "Invitados:" line: name, team (Claro, Oscuro or sin asignar) and goals.

## What is stored

| Piece | Decision |
|-------|----------|
| Table | `fulbo_parejo.match_guests(match_id, name, team, ordinal, goals)`. `team` null means the guest sat out. Rows are deleted with their match. |
| Identity | Name only (trimmed, 1–60 characters). A guest is never a Jugador, has no rating, no rating events and no chemistry. The client's opaque `guest:` id never reaches the server. |
| RPC | `record_match_with_guests(p_roster_id, p_team_one, p_team_two, p_unassigned_player_id, p_outcome, p_goal_difference, p_performance_ratings, p_guests)`. Teams hold roster ids only; `p_guests` is `[{name, team: 1\|2\|null, goals?}]`. Performance votes are for roster players only. |
| Validation | Equal team sizes counting guests, at least one roster player playing, at most one person unassigned in total, valid names, teams and non-negative goals. Same permission and lock as `record_match`. |
| Privacy | Same as the match tables: only managers (`can_write_roster`) can read guests. Clients cannot write the table; only the RPC can. Accounts with the Jugador role see nothing new. |
| Unchanged | `record_match` and its contract. Roster-only matches still use it. |

## How guests affect ratings

The rating model (`docs/bayesian-ratings.md`) predicts the goal margin from the mean strength of each team. The replay treats each guest as an **unknown player seen once**:

- The guest counts in his team's size. A roster player in a 5-player team keeps a 1/5 share of the team mean.
- The guest's expected strength is the pre-match mean of the roster players in that match. It is a fixed number, so the guest does not tie other players' ratings together.
- The guest adds the variance of a brand-new player (σ₀ = 10 on the 100 scale, 1 on the 10 scale) to the margin's noise. The result therefore says less about the roster players, and their updates get smaller.

**Why not just ignore guests?** Ignoring them would compute each team's mean over its roster players only. That assumes the guest is exactly as good as his teammates and that we are sure of it. Roster players would then take the full credit or blame for the guest's play. Marginalising the guest keeps the shares right and is honest about what we do not know.

**Trade-off:** a very strong or very weak guest still moves the roster players a little, because the model cannot know how good he was. The extra noise limits that effect, but does not remove it.

A roster-only match takes exactly the previous code path. The guest terms only run when a match has guests.

## Verification

- `supabase/tests/guest_match_results.sql`, run on disposable `postgres:17-alpine` with the full migration chain:
  - **Regression:** a roster-only timeline reproduces a golden snapshot captured on the chain before this migration, and `record_match_with_guests` without guests gives the same result as `record_match`.
  - **Model:** the update of a 2-vs-2 match with one guest matches the closed-form Kalman value. A draw between teams of equal expected strength moves nobody. A team made only of guests still informs the roster team.
  - **Storage:** names are trimmed, and goals keep 0 apart from null.
  - **Replay:** a mixed timeline replays to the same values as live recording. Edits work, and deleting a match deletes its guests.
  - **Validation** and **privacy:** a read-only member cannot record or read guests, and a client cannot insert guests directly.
- `bayesian_ratings.sql`, `rating_timeline.sql`, `roster_lifecycle.sql` and `match_history_substitutions*.sql` still pass.
- Vitest: 207 tests pass, and `npm run build` succeeds. They cover the payload mapping, the repository RPC call, history mapping, the guest row in the result editor and the history guests line.
- Orca browser in demo mode, desktop and 390 px: a mixed proposal shows the result buttons. Guests get a goals-only row, and keyboard Tab moves from a roster player's goals to the guest's goals. Saving reaches the demo's "No disponible en modo demo" message, because demo mode cannot record results.

## Limitations

- Editing a recorded match cannot change its guests (names, teams or goals). Changing the outcome, margin, roster votes and roster substitutions still works.
- The history guests line is checked by unit tests only, because demo mode cannot record results.
- Statistics and chemistry ignore guests on purpose.
- **Seam:** this migration replaces the body of `replay_roster_ratings`. Any later rewrite of the replay, such as an incremental replay, must keep the guest terms: the `match_guests` team counts, the guest mean in the prediction and the guest variance in the innovation.
- **Backups:** `infra/railway/archive_contract.py` admits `match_guests` (`GUEST_RESULT_TABLES`) only on the timeline generation and only with its data and RLS entries. The CI ledger check compares the migrated tables with the contract. This builds on the Railway lane's commits for the Elo snapshot tables (cherry-picked here); rebase after that branch merges.
