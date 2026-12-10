# Restore roster and matchmaking capabilities
Base: `origin/main` (`5379a6841982be176d53b630c245900c06d1fc2e`), verified against GitHub. Integration branch: `codex/restore-roster-matchmaking`.
Runner: Vitest, build and isolated local PostgreSQL checks where applicable; affected desktop/mobile browser journeys. Delivery strategy: ask-on-risk only if publication is requested; forecast exceeds 400 authored lines. No remote writes authorized.

## Specs
- S1 — “En el listado del plantel, no se entiende la media que vale. Quiero que en el listado se vea la que realmente vale para armar el equipo. Despues en el detalle que se vea la media inicial y la aprendida”
- S2 — “quiero que al modificar la media inicial, modifique la aprendida por el mismo cambio, pero no se pierda. añadir un boton resetear para cuando se quiera olvidar la aprendida”
- S3 — “quiero que cada jugador tenga una posicion secundaria, que sirva para ensamblar mejor los equipos”
- S4 — “muchos mas emojis, todos los que encajen, por ejemplo un pie desnudo”
- S5 — “Quiero poder invitar usuarios, que no vea las medias del plantel y no pueda modificar nada, solo que puedan armar un partido con los jugadores del plantel al que se los invito. Distinto a los DTs del plantel, que pueden ver y modificar las medias y debo seguir pudiendo invitarlos”
- S6 — “Poder sumar "invitados" al partido, jugadores ajenos al plantel, que solo jugaran ese partido y no sabemos como juegan entonces no amerita crearle un jugador con media”
- S7 — “Ampliar la informacion que se muestra en el detalle de cada jugador”
- S8 — “Antes habia hecho un sistema de quimica. Veo que se perdio, en que quedo eso?”
- S9 — “orquesta el desarrollo de los 4 bloques en paralelo.”
- S10 — “recupera todo lo que desaparecio junto a la quimica ya que creo que habia mucho hecho que ya no esta (por ejemplo, lo que dije de la segunda posicion tambien ya existia)”

Acceptance: S1–S2 use the actual matchmaking rating, preserve its learned delta on base edit, and reset explicitly without deleting matches or resurrecting discarded learning during replay. S3–S4 preserve the primary position's priority and existing icons, and include 🦶. S5 keeps DT invitations and server-enforces proposal-only permissions, with no rating or derived metrics in responses. S6 distinguishes temporary players from invited accounts; no roster row, durable skill rating, or chemistry contribution. S7–S8 restore evidenced player details and pair insights without swapping out the active chemistry model silently. S9–S10 run isolated planning lanes concurrently and reconcile legacy features to current Railway contracts. Inventory product behavior, not just removed files; do not revert the migration, resurrect superseded fixes, change production, or interpret the presence of old SQL as proof of runtime schema. Keep the historical inventory and decisions here.

## Tasks
- T1 · S1 S2 S7 S10 · delegated · Ratings, reset and player detail/history parity · implementation ready · Risk: item 1 (durable reset and match replay).
- T2 · S3 S4 S8 S10 · delegated · Positions, emoji catalog, chemistry, historical capability inventory · implementation ready · Risk: item 3 (shared matcher and positions contract).
- T3 · S6 S9 S10 · delegated · Temporary match guests and historical matchup/parity check · implementation ready · Risk to be refined (match recording contract if supported).
- T4 · S5 S9 S10 · delegated · Account invitations, role projection and privacy; access parity · implementation ready · Risk: item 2 (authorization and private ratings).
- T5 · S1–S10 · integration and applicable independent verification after local checks · pending lanes · include correlated roster, rating, chemistry and role scenarios.

- T6 · S10 · delegated after inventory reconciliation · Restore remaining evidenced PWA, admin, multi-roster/branding and any cross-block parity not assigned above · pending scope/safety checks.

## Log
L1 (2026-12-10, initial request):
Planifica y orquesta el desarrollo de los siguientes items:
1. En el listado del plantel, no se entiende la media que vale. Quiero que en el listado se vea la que realmente vale para armar el equipo. Despues en el detalle que se vea la media inicial y la aprendida
2. quiero que al modificar la media inicial, modifique la aprendida por el mismo cambio, pero no se pierda. añadir un boton resetear para cuando se quiera olvidar la aprendida
3. quiero que cada jugador tenga una posicion secundaria, que sirva para ensamblar mejor los equipos
4. muchos mas emojis, todos los que encajen, por ejemplo un pie desnudo
5. Quiero poder invitar usuarios, que no vea las medias del plantel y no pueda modificar nada, solo que puedan armar un partido con los jugadores del plantel al que se los invito. Distinto a los DTs del plantel, que pueden ver y modificar las medias y debo seguir pudiendo invitarlos
6. Poder sumar "invitados" al partido, jugadores ajenos al plantel, que solo jugaran ese partido y no sabemos como juegan entonces no amerita crearle un jugador con media
7. Ampliar la informacion que se muestra en el detalle de cada jugador
8. Antes habia hecho un sistema de quimica. Veo que se perdio, en que quedo eso?

L2 (2026-12-10, authorization and breadth):
orquesta el desarrollo de los 4 bloques en paralelo.
recupera todo lo que desaparecio junto a la quimica ya que creo que habia mucho hecho que ya no esta (por ejemplo, lo que dije de la segunda posicion tambien ya existia)

L3 — Compare `eb45a16^`, `eb45a16`, `b021b24` and current main. Initial inventory candidates: player/roster stats, explanation of team proposals, optional goal entry, roster roles/admin, roster switching, PWA install prompt and admin metrics. Classify as actually missing, present again, deliberately retired/platform-specific, or not yet proven. Do not assume all these shipped before cutover. Role/guest preflight `ctx_b5c215fca59d` verified static source, not live RLS. RDD effective off, no native review started; functional checks and named independent verification still required.

L4 — Orca Run `run_19bad8fb8016`: four concurrent read-only planners ready, T1 `ctx_abca87e2d093`, T2 `ctx_4769e7e912c1`, T3 `ctx_ebe4a5e6e704`, T4 `ctx_1d20c7225085`. No implementation or verification claims. Integration worktree `mudskipper`; conflicting source edits will use isolated worktrees from the confirmed main point. Resume from Orca worker_done deliveries, not a polling loop.

L5 (2026-12-10, execution and notification): “Cuando terminen de revisar, arranca la implementacion de los 4 bloques en paralelo y avisame que encontraron.” Product ideas requested in chat only; not added to implementation scope.
L6 — T4 planner mapped (ctx_1d20c7225085): historical role picker and reusable three-day links (owner invites DT; owner/DT invite player), source UI omits role selection and currently loads private data uniformly. Design requires role-scoped API and allowlisted lineup payload, not UI hiding. No deployed policy verified.
L7 — T3 planner mapped (ctx_ebe4a5e6e704): current RPC only accepts roster players, so mixed proposals may be shared but must not attempt official result recording; do not silently drop temporary identities or affect Elo. Missing legacy mobile changes affordance, proposal explanation, roster title/movement arrows in PNG, and optional goal entry found. Parent verified that splitEven currently removes third and subsequent primary goalkeepers; pin participant conservation in T2/T3. Docker daemon reachable (29.4.2); no runtime tests run.

L8 — T1 planner mapped replay across match edits/deletes, position of reset events, historical statistics, roster search/sort/archive, and optional goals. Baseline currently resets learned rating on base edit and does not remember explicit reset boundaries. T2 planner confirmed secondary positioning and pair detail are missing; team chemistry weighting survives. The previous product also had match reasoning, mobile swap affordance, optional goals, roster creation/rename/access controls, statistics, PWA install prompt, admin UI and richer match share. Current working roster startup, OAuth pending-invite, switcher/preferences, history editing and sharing are not to be rolled back. Preserve alternate paths in the current Railway build; don't resurrect a previous hosting provider or add offline promises.

L9 — Seams: T1 owns rating and result/history mutation wiring, SquadTab, PlayerDetail and statistics. It owns the write-side compatibility fix for optional historical goals and preserves zero vs omitted/null; T3 can restore PNG features and temporary-only draft, not SQL. T2 owns the optimizer and positions, chemistry insights and explanation and may adapt shared domain models; coordinate field names directly in worker mail. T4 owns role resolution, minimized DTO and API security; proposal response is explicitly identity-only. For restricted accounts use roster IDs only, matching the user request; temporary participants for managers are draft-only, including no official result when one is present/unassigned. Infrastructure code may be authored and tested locally, never provision services or apply production changes. T5 integrates App/repository/CSS hunks and reruns the cross-lane tests and browser journey. Remaining historical PWA/admin/multi-roster cutover parity is tracked as T6; it is not proven recovered just because a file exists.
