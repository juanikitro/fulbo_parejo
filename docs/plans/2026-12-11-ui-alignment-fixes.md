# UI alignment fixes (11 December 2026)

Small visual fixes on the call-up, squad and header, plus a layout fix for the team cards on small phones. Linked from [../mobile-first.md](../mobile-first.md).

## What changed

| Area | Change |
|------|--------|
| Header icons and the custom-mode toggle | The icon buttons now center their icon with flexbox instead of grid. |
| Call-up tools | "Pegar lista de WhatsApp" is now **"Pegar desde WhatsApp"**. "Asignar desde el plantel" is now **"📌 Equipos fijos"** and sits next to it in one row (`.callup-tools`). The "Fijar jugadores" heading and its helper text are gone. |
| Fixed teams | `TeamAssignmentControls` takes a `leadingAction` prop and renders it first in the same toolbar. The proposal note, "Quitar todas las asignaciones" and the per-player list appear only when needed. The counter moved into the toggle label (`Equipos fijos · N`). |
| Squad heading actions | "⚖️ Reajustar medias" and "📇 Desde contactos" wrap the emoji in an `aria-hidden` span. The buttons are `inline-flex`, so the icon stays vertically centered when the label wraps. |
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

## Known limitation

At 340 px and narrower, squad list rows still truncate player names to one or two letters. That happened before this change and is not fixed here.
