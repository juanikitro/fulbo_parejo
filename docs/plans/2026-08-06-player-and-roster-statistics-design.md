# Player and roster statistics design

## Goal

Give each roster a clear historical summary and give each player a readable personal progression, without adding navigation or persisting derived metrics.

## Experience

The existing **Historial** screen gains a compact **Resumen del plantel** above the match list. It shows outcomes across the loaded history (Claro won, draws, and Oscuro won), a centered goal-difference chart, and the three largest positive and negative player rating changes.

The existing player detail modal gains a cumulative Elo progression line, wins/draws/losses, net rating change, and concise recent-trend wording. Charts are responsive SVGs with text and accessible labels. With insufficient history, the UI explains that no trend can yet be inferred.

## Data and behavior

All statistics derive from the existing match and player histories; there is no persisted aggregate. Loading earlier matches extends the roster summary; record/edit/delete refreshes the already queried histories and summaries. The personal trend and net Elo describe **recorded matches**, not the player's current learned rating. Base changes and resets do not remove historical matches or turn that chart into an audit of all rating events.

## Rating behavior

| Action | Effect |
| --- | --- |
| Open the squad | Show the operational rating used by matchmaking: 40% base + 60% learned. |
| Open a player | Show operational, base, and learned ratings separately, alongside match statistics. |
| Change the base | Add the difference to the current learned rating. A metadata-only edit omits the base change, even if another browser changed it meanwhile. |
| Reset learning | A manager explicitly sets the learned rating to the current base without removing matches. |
| Edit a historical result | Recompute Elo in event order. An omitted player goal count preserves its saved value; an explicit blank clears it and zero remains a recorded count. |

The forward migration serializes rating writes by roster. Old matches replay in their existing timestamp/ID order; later matches, base changes, and resets share a database sequence. A reset therefore stays in effect even when someone corrects an earlier match. The migration cannot recover learning already lost by older clients. Direct authenticated updates to rating columns are intentionally disabled; deploy the compatible editor with the migration rather than leaving an old editor that writes those columns directly.

For integration, shared-roster access must use the role-aware view from the access lane. Guest-aware result writes must acquire the same roster lock before computing Elo and assign a sequence position to the match. Player detail accepts a chemistry panel separately; it does not implement a second chemistry model.

## Validation

Run frontend tests and build from the repository root, and run `supabase/tests/rating_timeline.sql` against a disposable PostgreSQL database with the ordered migration chain applied. The SQL covers owner and technical operations, read-only reset rejection, non-adjacent legacy edits/deletion, resets, metadata-only edits, and optional goals. A two-session PostgreSQL check observed a metadata writer wait for an in-flight result on the same roster and preserve its learning. The React markup checks verify labels and error states; the current default Vitest include only covers `.test.ts`, so use a config that also includes `.test.tsx` for those checks. Integrated browser and keyboard acceptance are separate.

The backup and restore scripts select the whole application schema. A local PostgreSQL custom dump and restore recovered both the sample event rows and the current sequence value. The existing backup guard only checks the previously required table list; a separate validation change should check the new event table and sequence explicitly. No backup script was changed in this lane.
