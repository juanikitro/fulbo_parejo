# Bayesian player ratings (sequential ridge / Kalman filter)
Branch: `codex/bayesian-ratings` from `main` (`8ff4396`). Delivery strategy: ask-on-risk; no remote writes requested. Runner: Vitest (`npm test`), `npm run build`, SQL tests on disposable `postgres:17-alpine` in Docker.
Note: another session committed its demo-mode work (686e8ec) onto this branch while T1/T2 ran; this feature builds on it.

## Specs
- S1 — “implementa la p1 para manejar el aprendizaje de la media y como va mejorando cada uno (hazlo tambien que funcione para lo historico)”. P1 = ridge regression over history with the initial rating as prior (θᵢ ~ N(baseᵢ, σ₀²)), goal-difference observations of team means, uncertainty σᵢ, recency/form drift, robust clamp on large margins. Implemented as the exact sequential equivalent (full-covariance Kalman filter), replayed over the whole stored history so existing rosters are recomputed. The learned rating becomes the posterior mean and replaces the fixed 0.4/0.6 blend.
- S2 — “la p2 para cuando se crea un jugador, haz que la UI/UX sea buena”. P2 = initial rating by anchoring (“mejor que X, peor que Y” → midpoint, σ₀ = half gap) and by several raters (mean shrunk toward the roster mean, σ₀ from disagreement), plus a plain number with a confidence level.
- S3 — “ademas haz un boton que diga "reajustar medias" y te permita hacer el orden e los jugadores comparando como decis”. Pairwise “¿quién juega mejor?” comparisons produce an order; the order is mapped onto the current rating ladder and applied as a Bayesian observation (not an overwrite), stored in the replayable timeline.
- Assumption (A1): performance votes keep existing but are centred within each team, so they reallocate credit without inflating the scale (P3 fix needed for S1 consistency).
- Assumption (A2): previous Elo values are backed up in a private table before the backfill.

## Tasks
- T1 · S1 S3 A1 A2 · inline (high risk: item 1 backfill of stored ratings, item 3 RPC contract) · SQL migration `20261211100000_bayesian_ratings.sql` + SQL tests · status: done (SQL suites pass on postgres:17)
- T2 · S1 S2 S3 · delegated writer (parallel with T1, disjoint surface: TS/UI) · domain priors, assessment sorter, repository/demo, player form, squad, assessment modal, player detail, guide text · status: done (197 Vitest, build)
- T3 · S1–S3 · inline · docs + browser verification + screenshots · status: done (docs/bayesian-ratings.md; Orca browser desktop + 390px)

## Log
- L1 (2026-12-11, verbatim): “no quiero implementar la p4. implementa la p1 para manejar el aprendizaje de la media y como va mejorando cada uno (hazlo tambien que funcione para lo historico) y la p2 para cuando se crea un jugador, haz que la UI/UX sea buena, ademas haz un boton que diga "reajustar medias" y te permita hacer el orden e los jugadores comparando como decis”
- L2: Contract between T1 and T2 — columns `players.prior_sd numeric(5,2)`, `players.rating_sd numeric(5,2)`, `match_participants.rating_after numeric(6,2)`, `match_participants.rating_sd_after numeric(5,2)`; RPC `apply_rating_assessment(p_roster_id uuid, p_ratings jsonb [{player_id, rating}]) returns setof players`. Model constants on the 100 scale (×0.1 on legacy 10-scale rosters): prior σ₀ 10, goals per rating point 0.15, margin noise 2.5 goals, drift 1.0 per match played, unknown-margin win ±1.5 goals, margin clamp ±6, performance step 1 point per centred vote level with noise 6, assessment noise 5.
- L3: Calibration after probing real values: performance step lowered from 3 to 1 point per vote level (votes were as strong as a 6-goal win). Browser check found arrow shortcuts lost after the step change (focus left the dialog); fixed by refocusing the dialog. Vote placeholder now follows the roster scale.
- L4: Independent verifier (sonnet): S1/S3/A1/A2 pass, no blockers; reference implementation matched replay exactly; backfill on seeded Elo history OK; security probes pass. Non-blocking: backfill aborts on incomplete completed matches (pre-existing behaviour) -> pre-flight query documented.
