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
| Solver | Full-covariance Kalman filter. This is the exact sequential form of ridge regression with the initial rating as prior. `fulbo_parejo.replay_roster_ratings` is the entry point; the model loop lives in `rating_replay_timeline` (see [Incremental replay](#incremental-replay)). |
| Single source of truth | `record_match`, `manage_match_history`, `update_roster_player` (base change), `reset_player_learning` and `apply_rating_assessment` all end in a replay. A pure append resumes from the stored posterior; everything else replays in full. Both give the same numbers, so live writes and history edits always agree. |
| Form drift | Each match played adds 1.0² to the variance, so recent form keeps counting. |
| Robustness | The margin is clamped to ±6 goals. A win without a recorded margin counts as 1.5 goals. A draw counts as 0. |
| Performance votes | Centred within each team and re-centred after weighting: 1 point per vote level, noise 6. They redistribute credit inside a team and cannot inflate the scale (the old ±50 % multiplier could). |
| Base edit | Shifts the prior, and therefore the learned mean, by the same amount. This keeps the previous behaviour. |
| Reset | Mean back to base, σ back to σ₀, correlations with other players dropped. Matches are kept. |
| Assessment | The client maps the pairwise order onto the selected players' own rating ladder, so the scale and the mean are preserved. Each player then gets an observation `θ = target + N(0, 5²)`, stored in `player_rating_events.assessed_rating`. |
| Scale | One 1-100 scale. Legacy 10-point rosters were converted (× 10) by `20261212110000_hundred_point_rating_scale.sql`; `roster_rating_scale` now always returns 100. See [the design](plans/2026-12-11-player-card-account-link-design.md#1-the-1-100-scale-migration-20261212110000_hundred_point_rating_scalesql). |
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
- [x] Incremental replay, `supabase/tests/incremental_rating_replay.sql` (PostgreSQL 17, full chain). On random timelines in a 100-scale and a 10-scale roster (3 seeds × 60 steps: appends, double appends, guests, edits, deletes, back-dated matches, base edits, resets, assessments, new players, prior changes, vote edits, archives), every replay takes the expected path. Every state equals a forced full replay: 218 incremental and 142 full checks. It also covers `record_match`, the model-digest and missing-snapshot fallbacks, grants, and the roster cascade.
  - RED: before the migration, the test fails (`roster_rating_state` missing).
  - Mutation: processing appended matches in reverse order fails the test.
- [x] Backup contract: `test_restore.py` and `test_backup.py` cover the new table (archived with data and RLS; rejected without data, without RLS, or without the timeline). RED before the contract change: 2 errors. GREEN: 33 tests OK (with `test_migrate`). `ledger-checks.mjs` passes against a locally built migrations image, including "every fulbo_parejo table … is admitted".
- [x] Concurrency probe: 8 sessions each ran 5 `record_match` calls on the same roster at once. All 40 replays were incremental, and the final ratings and every participant row equalled a forced full replay exactly (difference 0).
- [x] All earlier SQL suites and `guest_match_results.sql` pass with the new migration on top.
- [x] Independent verification of the incremental replay (separate agent):
  - The full-replay loop is semantically identical to the guest-lane replay.
  - Probes for status changes, null or raised `rating_order`, order ties, guests added to old matches, vote, margin and `created_at` edits, players moved between rosters, 10↔100 scale switches, prior edits and late events all fell back to a full replay, with zero difference.
  - Four concurrent writers × 15 appends stayed incremental and exact, with no deadlock.
  - New objects are closed to `anon` and `authenticated`.
- [x] Calibration: 43 Vitest tests in `src/calibration`, including the fixture check against the real SQL replay (guests, null margins, assessment, base edit, reset). The full suite (242 tests) and `tsc -b` pass in Docker (`node:22`).

## Incremental replay (migration `20261211210000_incremental_rating_replay.sql`)

**Why.** A full replay is O(matches × roster²) in PL/pgSQL and runs on every recorded match. The filter is causal: a match appended at the end of the timeline cannot change any earlier posterior. So an append only needs the last posterior and one more update.

**How it works.**

1. Every replay stores the posterior in the private table `roster_rating_state`: player ids, mean vector, full covariance, the last timeline order, and a digest of every replay input.
2. `replay_roster_ratings` takes the roster lock (`lock_rating_timeline`, already held by every caller) and tries `replay_roster_ratings_incremental` first.
3. The incremental path resumes only when all of these hold:
   - a snapshot exists and was written by the same model code (`rating_model_digest`, an md5 of the replay functions' source);
   - the roster has exactly the same players;
   - the digest of everything ordered at or before the snapshot is unchanged: players (seed, prior σ, base), matches and results, participants and votes, guests, rating events, and anything without an order;
   - nothing but completed matches comes after the snapshot.
4. Otherwise `replay_roster_ratings_full` replays from the priors. Edits, deletes, back-dated matches, base edits, resets, assessments, new or removed players, prior changes and constant changes all land here.
5. Both paths run the same loop (`rating_replay_timeline`) with the same float8 state, so the results are identical, not just close.

| Piece | Decision |
|-------|----------|
| Digest | Sum of a 64-bit hash (`hashtextextended`) per input row. It is O(rows) set-based SQL, not O(rows × roster²) PL/pgSQL. |
| Observability | `roster_rating_state.last_mode` (`full` or `incremental`) and `incremental_count`. |
| Safety | The table is a cache. Deleting a row only makes the next replay full. RLS is on and clients have no grants. It is deleted with its roster. |
| Guests | The loop includes the guest terms of `20261211200000_guest_match_results.sql`; guest rows are part of the digest. |
| Migration | Seeds a snapshot for every roster with a full replay. Stored ratings do not change. |
| Digest normalisation | Numbers go through `trim_scale` and `created_at` is hashed as an epoch, so `51.5` and `51.50`, or a different session time zone, do not force needless full replays. |
| Write window | The full replay reads its digest before the loop. A write that slips in while the loop runs is never recorded as already replayed; at worst the next replay is full. |
| Backups | `roster_rating_state` is in the strict archive contract (`infra/railway/archive_contract.py`, `RATING_STATE_TABLES`): timeline generation only, with data and RLS. The CI drift check in `ledger-checks.mjs` admits it. |

**Benchmark** (local PostgreSQL 17 in Docker, random rosters; one appended match; times vary ±30 % between runs):

| Roster | Full replay | Incremental append |
|--------|-------------|--------------------|
| 20 players, 200 matches | ~140–190 ms | ~20 ms |
| 40 players, 500 matches | ~500–820 ms | ~20 ms |
| 100 players, 1000 matches | ~4.2 s | ~60 ms |

The full replay costs the same as before this change. The remaining incremental cost is mostly the digest pass, which is linear in the history.

**Why the snapshot is archived, not excluded.**

- *Excluding it* would make backups slightly smaller. But the archive contract and the restore check expect an exact table and data inventory. It would need `--exclude-table-data` plus a restore-side exception, and every roster's first replay after a restore would be full.
- *Including it* reuses the existing `match_guests` pattern, and a restore stays an exact copy.
- *Safety:* a restored row is safe even if stale. The model digest and the input digest are checked before resuming, and a missing row only forces a full replay (tested).
- *Cost:* one roster × n² doubles (20 players ≈ 3 KB).

**Seam with guest results.** `20261211200000_guest_match_results.sql` replaced the old `replay_roster_ratings` body. This migration runs after it and moves that body, guest terms included, into `rating_replay_timeline`. Future model changes edit `rating_replay_timeline` (and `replay_roster_ratings_full` for priors and events); the model digest then invalidates old snapshots automatically.

## Why a rating moved (match detail, `src/domain/ratingExplanation.ts`)

**Problem.** The history card only showed each player's total change. A winner who lost points, or a loser who gained them, looked like a bug. It is not one: the sign comes from the result *against the expected margin*, plus the performance vote within the team.

**What the user sees.** Tap a match in Historial (or focus its title button and press Enter). A sheet (`src/views/MatchRatingDetail.tsx`) shows:

1. The expected margin before the match ("Oscuro llegaba como favorito por 1.28 goles"), the margin the model used ("Ganó Claro por 1", or "cuenta como 1.5" / "cuenta como 6" for an unknown or clamped margin), and what the gap does ("Claro rindió 2.28 goles más de lo esperado: …").
2. Per team, its mean before the match, and per player the total change split into **Resultado vs. lo esperado** and **Voto &lt;level&gt;**.

**How it is computed.** No new data or migration: the breakdown is rebuilt in the client from what the replay already stores per participant.

| Value | Source |
|-------|--------|
| Pre-match mean | `rating_after − rating_offset` |
| Expected margin | `0.15 × (team mean − team mean)`, with guests at the mean of the rated participants (same as the replay) |
| Vote share | `σ²_after / (σ²_after + 6²) × (vote − team vote mean)`, re-centred per team. `σ_after` is `rating_sd_after`; votes are applied after the margin update and do not change the variance, so this is exact. |
| Result share | `rating_offset − vote share`. It includes the full-covariance effect (uncertainty and links from past matches), which is why it differs between teammates. |

`loadHistory` now also selects `rating_after` and `rating_sd_after`. A match without them (for example the local demo, whose history is empty) shows "No hay datos guardados para desglosar este partido." with the totals only.

**Keeping it in step.** `ratingExplanation.ts` copies the replay constants (0.15, 1.5, 6, vote step 1, vote noise 6). Its test replays the whole SQL reference timeline (`src/calibration/fixtures/sql-replay-reference.json`) with the reference model and checks, for every match, the expected margin against `predictMatch` and the vote share against a second replay with all votes at 0 (precision 1e-9). Changing a constant in `rating_replay_timeline` and `src/calibration/model.ts` without this file makes that test fail.

**Before the match (creator only).** The pitch panel shows "Qué se espera" above **Compartir** for owners and technical staff (`src/views/MatchForecast.tsx`). `forecastProposal` takes each roster player's current `learnedRating` (the replay's next pre-match mean) and counts guests at the mean, through the same `forecastMatch` the post-match breakdown uses. It says who is favourite and by how many goals (even below 0.25), and which result makes each team's players gain: the favourite needs to win by `floor(margin) + 1` goals or more; at a margin of 6 or more it cannot gain, since the model counts at most 6. It leaves out correlations and votes, and says so for votes. Nothing of it reaches the public link.

**Limitations.** The result share is not split further into "own result" and "correlation with past teammates"; the note in the sheet says so in plain words. The history card still groups pills by sign, not by team.

## Calibration (offline harness, `src/calibration/`)

**Why.** The constants were reasoned defaults. Fitting them needs data; the first version of this harness had no access to production. The harness is offline and reproducible, so it can be re-run on a real export.

**How it works.**

1. `model.ts` is a TypeScript reference of the SQL model, with guests. `fixtures/sql-replay-reference.json` is a roster replayed by the real SQL and exported. A test checks that the TypeScript model reproduces it (mean within 1e-6, σ within the stored 4-decimal rounding).
2. `evaluate.ts` scores walk-forward: each match is predicted from the posterior before that match. Metrics: margin log-likelihood, 3-way Brier score, and goal-difference MAE.
3. `fit.ts` grid-searches σ₀, goals per point, margin noise and drift by mean predictive log-likelihood. Assessment noise is fitted only if the export contains assessments; otherwise it is reported as not fittable.
4. `synthetic.ts` generates rosters from known true skills to check that the fit recovers known constants.

**Run it.**

- Synthetic study: `npm run calibrate -- --synthetic [--seed N]`.
- Real data:
  1. Export one roster, read-only: `psql "$DATABASE_URL" -At -v roster=<uuid> -f docs/rating-calibration-export.sql > roster.json`. Names are not exported.
  2. Fit: `npm run calibrate -- roster.json [--grid coarse|fine] [--burn-in N]`.
  3. Change the constants only if the fitted values beat the defaults clearly, and on more than one roster. Edit them in `rating_replay_timeline` and `replay_roster_ratings_full` in a new migration, mirror them in `src/calibration/model.ts`, and regenerate the fixture.

**Synthetic findings** (3 rosters × 24 players × 150 matches per scenario, seed 1, coarse grid):

| True process | Fitted σ₀ / k / noise / drift | LL fitted vs defaults |
|--------------|-------------------------------|-----------------------|
| Defaults (10 / 0.15 / 2.5 / 1) | 13 / 0.10 / 2.5 / 2 | −2.407 vs −2.409 |
| k = 0.10 | 6 / 0.10 / 2.5 / 2 | −2.361 vs −2.368 |
| k = 0.25 | 8 / 0.25 / 2.5 / 1 | −2.404 vs −2.418 |
| noise = 2 | 10 / 0.15 / 2 / 0 | −2.178 vs −2.221 |
| noise = 3.5 | 16 / 0.15 / 3 / 0 | −2.610 vs −2.664 |
| drift = 0 | 10 / 0.10 / 2.5 / 0.5 | −2.368 vs −2.374 |
| drift = 2 | 10 / 0.10 / 2.5 / 2 | −2.406 vs −2.410 |

- When the data follow the defaults, the defaults score within 0.002 log-likelihood per match of the optimum. Each fitted value is within one grid step.
- Goals per point and margin noise are recoverable. σ₀ and drift are weakly identifiable from a few hundred matches.
- **Decision: the shipped defaults stay.** Synthetic data can only show that the harness works; it cannot say which constants fit real football. The real-data fit is below.
- Tightly balanced teams carry little signal and bias the fitted goals-per-point downward. Real rosters that balance well may under-estimate it.

**Real-data findings (2026-12-12).** Exported read-only from production through `railway ssh` into the `postgres` service (`default_transaction_read_only=on`, no TCP proxy, no writes). Three rosters had completed matches: 13, 11 and 2.

| Roster | Players / matches | Defaults LL | Best fit (σ₀ / k / noise / drift) | Best LL |
|--------|-------------------|-------------|-----------------------------------|---------|
| A | 44 / 13 (42 base/assessment events) | −2.587 | 20 / 0.20 / 2.25 / 3 | −2.530 |
| B | 4 / 11 (10 wins without goal difference, mostly guests) | −3.929 | 20 / 0.30 / 4 / 3 | −3.081 |

- Roster B is not usable: four rated players, and ten of eleven results carry no goal difference. Roster C (two matches) was not fitted.
- On roster A, a profile over goals per point with the other constants at their defaults gives LL −2.665 (0.05), −2.623 (0.10), −2.588 (0.15), −2.564 (0.20), −2.555 (0.25), −2.557 (0.30), −2.587 (0.40). The optimum is near 0.25, but the gain over 0.15 is 0.03 per match over 13 matches, well inside the noise: single results miss the prediction by up to 5 goals.
- **Is the favourite over-punished?** Walk-forward with the defaults, the eight matches with a favourite (expected margin above 0.375 goals) ended on average 0.47 goals **better** for the favourite than expected. The data show no sign that 0.15 is too high; if anything it is slightly low. A value of 0.20-0.25 would make favourites under-perform on average instead.
- Every expected margin was below 1.7 goals, because the teams are balanced. As the synthetic study warns, that biases the fit downward and leaves goals per point weakly identified.
- σ₀ and drift went to the edge of the grid (20 and 3). With 13 matches this is over-fitting, not evidence.
- **Decision: the constants stay.** The rule above asks for a clear gain on more than one roster; there is one usable roster and the gain is not clear. Re-run after about 40 matches with goal difference on roster A, or on a second real roster.

## Limitations

- Every rating is on the 1-100 scale since `20261212110000`; the 10-point parts of the sections above describe history.
- The constants (σ₀ 10, 0.15 goals/point, noise 2.5, drift 1, assessment noise 5) are still reasoned defaults. The first real-data fit (2026-12-12, one usable roster with 13 matches) did not justify changing them; see "Real-data findings".
- A covariance update can move players who were not in a match. Their `rating_offset` rows do not show that movement; the final `learned_rating` and `rating_sd` do.
- Only pure appends are incremental. Any edit, back-dated match, base edit, reset or assessment still costs a full replay, which is O(matches × roster²).
- The incremental path still reads the whole history once to check the digest. That pass is linear and set-based, but not constant time.
- The digest is a sum of 64-bit hashes. Two different changes that collide would be missed; the chance is negligible, and the input is the roster's own data.
- An assessment is evidence, not an override. A player ranked first can stay slightly below another one who has a lot of match history.
