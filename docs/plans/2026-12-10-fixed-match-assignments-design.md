# Keep selected players on assigned teams

The roster owner can fix call-up players to Claro or Oscuro for the current draft. Open **Fijar jugadores** in the call-up, choose a team for each player, then choose **Armar equipos**. In an existing proposal the controls show each player's current team, so a manual swap can be kept before choosing **Reequilibrar**.

## Draft behavior

| Scenario | Result |
| --- | --- |
| No assignments | The existing matcher and comparable/manual swaps behave as before. |
| Fixed players | The matcher fills the remaining places and only considers swaps between unfixed players. Both manual swap modes respect the same locks. |
| Odd call-up | Teams remain equal. Only an unfixed player can be explicitly shown as unassigned; the proposal accounts for every selected player. |
| Too many locks on one team or a missing player | The reason is shown with a recovery action. The last valid proposal and the current draft are not modified. |
| Remove an assignment | Choose **Sin fijar** or **Quitar todas las asignaciones**. A fixed player must be unfixed before removing them from the call-up. |

The current proposal may differ from newly selected locks until the next successful balance. Locks are in-memory UI state, isolated by roster and account. Discarding the match proposal after a result or a roster/player change also clears them. They never go into history, the roster API, ratings, or the share payload.

## Matcher and integration notes

- `createMatchProposal(..., assignments?)` keeps the no-lock split path. The constrained path validates equal-team capacity, seeds fixed players first, adds available keepers where they fit and uses the existing rating, positional, keeper and chemistry objective. Fixed assignments outrank a keeper preference when they make a split infeasible.
- The base split removes additional keepers from its unconstrained queue. This lane retains all of them in constrained proposals but does not change the unconstrained path; integrate that correction from recovery T2. Reconcile the keeper-seeding block with T2's positional/scoring changes, then verify conservation and assignment enforcement in both paths.
- App uses the existing owner check and performs no new role or rating reads. After recovery T4, connect the controls only to its privacy-safe, full-matchmaking capability. Do not enable the controls on a restricted-player path or derive suggestions from ratings that path cannot access. Reconcile recovery T3's swap UI with the same guard and locked-candidate exclusion.

## Verification

Run `npm test -- src/domain/matchmaking.test.ts src/domain/teamAssignments.test.ts`, `npm test` and `npm run build`. The focused cases cover odd-player conservation, over-capacity and stale constraints, unchanged proposals without locks, and locked-player exclusion from both swap modes.

The isolated Docker run passed all 13 focused tests, all 57 suite tests, and the production build. A temporary comparison against `5379a68` confirmed equivalent no-lock proposals and comparable swaps for even and odd call-ups with up to four keepers. This confirms parity, not a fix for the legacy no-lock keeper issue.

Orca browser verification used an isolated synthetic owner roster on desktop and at 390 CSS pixels. It exercised fixed assignments before balance, keeping a player after a custom swap, preserving the previous teams on a capacity conflict, and opening, selecting and clearing with the keyboard. A separate synthetic non-owner account did not see the controls. This was a browser check against a read-only fixture, not verification of real auth, database policy, history writes, or production.

At 390 × 844 with five call-up players, the fixed bottom navigation covered the original clear button. The clear action now comes before the player list, with a 44 CSS pixel target. The same Orca check hit the button directly without scrolling, cleared assignments by pointer and keyboard, and returned focus to **Fijar jugadores**. Rebalancing with three assignments to a two-player team still showed the error without replacing either team.

## Recovery integration

The shared matcher keeps the phase A positions, chemistry and no-lock behavior. Owner and technical users can lock selected roster players in both official and mixed drafts; temporary guests contribute one place but cannot be locked and have no positional or chemistry weight. Equal team capacity and locked sides remain hard constraints. Rebalancing failures leave the last valid proposal visible, while changing account, roster or access clears draft assignments. A restricted account uses only the separate proposal API, with no lock controls or client ratings. Verify the combined desktop and mobile flows again on the final candidate.
