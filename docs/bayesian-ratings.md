# Bayesian player ratings

Player ratings no longer come from Elo plus a fixed 0.4 × initial + 0.6 × learned blend. Each player now has a **rating (posterior mean) and an uncertainty (σ)**. The initial rating is only the starting point, and its weight fades on its own as matches accumulate. The whole history is recomputed with the same model, so existing rosters were migrated as well.

## Quick path

1. **Create a player**: give the initial rating as a number with a confidence level, by placing them between two known players ("Comparar"), or with several people's votes ("Votos"). The app stores a mean and a σ.
2. **Record or edit matches** as before. The server replays the roster timeline and updates every rating and σ.
3. **Reajustar medias** (squad tab): compare players in pairs. The resulting order is added as evidence; it does not overwrite the ratings.

## How it works

| Piece | Decision |
|-------|----------|
| Model | θᵢ ~ N(seedᵢ, σ₀ᵢ²). Each match observes `margin = 0.15 × (mean θ team A − mean θ team B) + N(0, 2.5²)` goals. |
| Solver | Full-covariance Kalman filter. This is the exact sequential form of ridge regression with the initial rating as prior. It runs in `fulbo_parejo.replay_roster_ratings`. |
| Single source of truth | `record_match`, `manage_match_history`, `update_roster_player` (base change), `reset_player_learning` and `apply_rating_assessment` all end in a full replay. Live writes and history edits therefore always agree. |
| Form drift | Each match played adds 1.0² to the variance, so recent form keeps counting. |
| Robustness | The margin is clamped to ±6 goals. A win without a recorded margin counts as 1.5 goals. A draw counts as 0. |
| Performance votes | Centred within each team and re-centred after weighting: 1 point per vote level, noise 6. They redistribute credit inside a team and cannot inflate the scale (the old ±50 % multiplier could). |
| Base edit | Shifts the prior, and therefore the learned mean, by the same amount. This keeps the previous behaviour. |
| Reset | Mean back to base, σ back to σ₀, correlations with other players dropped. Matches are kept. |
| Assessment | The client maps the pairwise order onto the selected players' own rating ladder, so the scale and the mean are preserved. Each player then gets an observation `θ = target + N(0, 5²)`, stored in `player_rating_events.assessed_rating`. |
| Scale | Rating-sized constants are multiplied by 0.1 on legacy 10-point rosters (`roster_rating_scale`). |
| Matchmaking | `operationalRating(player) = learnedRating`, the posterior mean. |

### Initial rating (client, `src/domain/initialRating.ts`)

- **Number + confidence**: σ = 15 % / 10 % / 6 % of the scale.
- **Anchors**: with both bounds, the midpoint and σ = half the gap (minimum 3 %). With one bound, ±5 % with σ = 8 %.
- **Votes**: the mean is shrunk toward the roster mean with a pseudo-count of 1. σ comes from the disagreement between raters, plus a 4 % floor, clamped to 3–15 %.

### Pairwise ordering (`src/domain/ratingAssessment.ts`)

Adaptive binary insertion, starting from the current order. Each new player is first compared with the weakest player already ranked, so a near-sorted roster costs about one question per player. Only a player who climbs triggers a binary search. Example: 12 players took 14 questions. "Parejos" (a tie) shares the ladder slots of the tied players.

## Data changes (migration `20261211100000_bayesian_ratings.sql`)

- New columns:
  - `players`: `prior_sd`, `rating_sd`.
  - `match_participants`: `rating_after`, `rating_sd_after`.
  - `player_rating_events`: `assessed_rating`.
- `rating_offset` now holds the change in that player's mean in that match.
- Before recomputing, the old Elo values are copied to `player_elo_backup` and `match_participant_elo_backup`. These tables are private, with RLS on and no grants. They allow a manual rollback.
- Backfill: every roster is replayed at the end of the migration.
- Pre-flight before production: the backfill aborts the whole migration if a completed match lacks a team or references a deleted player (the old Elo replay failed the same way). Check first with:
  ```sql
  select m.id from fulbo_parejo.matches m
  where m.status = 'completed' and (
    not exists (select 1 from fulbo_parejo.match_participants p where p.match_id = m.id and p.team = 1)
    or not exists (select 1 from fulbo_parejo.match_participants p where p.match_id = m.id and p.team = 2));
  ```
  Completed matches without a `match_results` row are skipped, as before.

## Verification

- [x] `supabase/tests/bayesian_ratings.sql` covers:
  - A wide prior learns faster than a narrow one.
  - Replaying the timeline gives the same values as live recording.
  - Margins scale the update and are capped.
  - With equal priors the update is zero-sum.
  - Votes are zero-sum within a team.
  - An assessment pulls the rating toward its target, reduces σ, and survives a replay.
  - Validation and permissions.
- [x] `rating_timeline.sql`, `match_history_substitutions*.sql` and `roster_lifecycle.sql` were adapted to the model's invariants instead of Elo numbers. They pass on PostgreSQL 17 with the full migration chain.
- [x] Vitest covers the priors, the sorter, ladder mapping, previews, the repository, and the demo.
- [x] Independent verification: a separate reference implementation matched the SQL replay exactly, the backfill ran on seeded pre-existing Elo history (legacy null ordering, base edits, resets, archived players, 10-point roster), and security probes passed (internal functions and backup tables are closed to clients; assessment input validation holds).
- [x] Browser check in demo mode, desktop and 390 px: creating a player in each mode, the full keyboard assessment flow, applying it, and the player detail.

## Limitations

- The constants (σ₀ 10, 0.15 goals/point, noise 2.5, drift 1, assessment noise 5) are reasoned defaults. They are not fitted to real data.
- A covariance update can move players who were not in a match. Their `rating_offset` rows do not show that movement; the final `learned_rating` and `rating_sd` do.
- A replay is O(matches × roster²) in PL/pgSQL. It is fine for amateur rosters (tens of players, hundreds of matches). Very large rosters would need an incremental path.
- An assessment is evidence, not an override. A player ranked first can stay slightly below another one who has a lot of match history.
