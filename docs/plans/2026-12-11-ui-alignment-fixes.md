# UI alignment fixes (11 December 2026)

Small visual fixes on the call-up, squad and header, plus a layout fix for the team cards on small phones. Linked from [../mobile-first.md](../mobile-first.md).

## What changed

| Area | Change |
|------|--------|
| Header icons and the custom-mode toggle | The icon buttons now center their icon with flexbox instead of grid. |
| Call-up tools | "Pegar lista de WhatsApp" is now **"Pegar desde WhatsApp"**. "Asignar desde el plantel" is now **"📌 Equipos fijos"** and sits next to it in one row (`.callup-tools`). The "Fijar jugadores" heading and its helper text are gone. |
| Fixed teams | `TeamAssignmentControls` takes a `leadingAction` prop and renders it first in the same toolbar. The proposal note, "Quitar todas las asignaciones" and the per-player list appear only when needed. The counter moved into the toggle label (`Equipos fijos · N`). |
| Squad heading actions | "⚖️ Reajustar medias" (and "📇 Desde contactos", removed on 12 December 2026) wrap the emoji in an `aria-hidden` span. The buttons are `inline-flex`, so the icon stays vertically centered when the label wraps. |
| Team cards | Below 480 px the two cards stack and the VS column becomes a horizontal strip. Names break between words (`overflow-wrap: break-word`), no longer letter by letter. |

## Why

- **Icon offset.** Each mask-icon button (`::before`) also holds its original glyph as a text node (`🔗`, `i`, `🛠️`) with `font-size: 0`. With `display: grid`, that text node became a second grid row (29.5 px + 10.5 px), which pushed the icon about 5 px up. Flexbox puts both items on one centered line.
- **Broken teams.** Side by side, each card is about 150 px wide at 390 px and about 125 px at 320 px. After the avatar and the rating column, about 25 px is left for the name. The legacy `overflow-wrap: anywhere` then split names one letter per line. Stacking gives each name the full width.

## Trade-offs

- On phones under 480 px, both teams no longer fit on one screen, so comparing them takes a scroll. Above 480 px, and on desktop, the side-by-side layout stays the same.
- The call-up pills use 12 px text on phones so they fit in one row at 390 px. Under about 360 px they wrap into two full-width rows.

## Verification

- `TeamAssignmentControls.test.tsx`: RED, then GREEN. It covers the new label and counter, that the old heading and copy are gone, and that the leading action comes first in the toolbar. `SquadTab.test.tsx` was updated for the icon span.
- Full suite: 653 tests pass. `npm run build` passes.
- Checked in Orca's browser, demo mode, dark theme, at 390, 340, 320 and 1280 px: header icon boxes now have one row, the call-up tools fit in one row at 390 px, the fixed-teams toggle works from the keyboard (Enter), and the stacked teams render at 320 and 390 px.

## Follow-up (same day)

### Squad names on phones

Below 480 px, a squad card puts the avatar, name and actions on the first row. The rating line moves under the name, indented to line up with it. Names now get about 114 px at 340 px wide, where they used to show one or two letters. Above 480 px the layout is unchanged.

### Goalkeepers in "Reajustar medias"

- Players whose **preferred** position is goalkeeper (`isGoalkeeper(preferredPosition)`) are listed last in the selection step. A note says: "Los arqueros se comparan solo entre ellos, al final."
- The assessment runs as segments (`assessmentSegments`, `startSegmentedAssessment` in `src/domain/ratingAssessment.ts`): field players first, then goalkeepers. A comparison never mixes the two groups. Undo steps back across the boundary.
- Each segment maps onto its own rating ladder. Goalkeepers trade places among goalkeeper ratings only, and field targets are not affected.
- A player with goalkeeper only as the secondary position stays with the field players.
- A lone goalkeeper gets no questions, and his rating does not change.

### "Aplicar reajuste" rejected in production

- **Evidence.** Railway HTTP logs of the `api` gateway show `POST /rest/v1/rpc/apply_rating_assessment 400` at 21:16:28 UTC on 11 December 2026. That is when PostgREST woke from Serverless sleep. A 400 means the database function rejected the request. A cold start would give a 503 instead. The PostgreSQL logs do not keep the exception text.
- **Hypothesis (not confirmed).** `apply_rating_assessment` only accepts ratings in `[0, scale]`. The client built the targets from current learned ratings without bounding them. A learned rating can drift past 100, for example after the 10-to-100 conversion multiplied an already drifted rating. Any target above 100 makes the server reject the whole request.
- **Fix.** `ladderTargets` and `segmentedTargets` take the scale and clamp each target into `[0, scale]`. The view passes `RATING_SCALE`. The server validation is unchanged.
- **Still possible.** The server also rejects a player who is no longer active, for example one archived on another device while the dialog was open. This fix does not cover that case. If the error appears again, the exact on-screen message tells which check failed.

### Verification

- RED, then GREEN, for segments, goalkeeper ladders, undo across segments, a lone goalkeeper, clamping, and goalkeepers listed last.
- Full suite: 662 tests pass. `npm run build` passes.
- Orca browser at 390 px, using a temporary page that mounted the dialog with the demo roster (deleted afterwards; the local demo has no `rosterId`, so the dialog cannot open there). The run went through 30 field comparisons, then one goalkeeper comparison (Pato vs Nico). The review showed separate field and goalkeeper sections. The squad cards were checked at 340 and 390 px.
