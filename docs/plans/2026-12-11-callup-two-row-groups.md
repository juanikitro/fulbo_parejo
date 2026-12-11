# Callup: two-row position lines and secondary goalkeepers

## What changed
- Each position line in the callup ("¿Quiénes vinieron?") shows at most two rows of player chips.
  A line that fits on one row stays on one row; otherwise it splits into two balanced rows in
  reading order, and anything wider scrolls sideways.
- The horizontal track is custom: a 4px thumb without arrow buttons that appears on hover or
  keyboard focus (always faintly visible on touch devices), plus a soft edge fade on the side
  that still has chips.
- Players whose **secondary** position is goalkeeper are also listed at the end of "Porteros",
  with a dashed, muted chip and a `2ª` tag (screen readers hear "portero secundario").

## How it works
- `groupCallupPlayers` (`src/domain/callup.ts`) returns `entries: { player, secondary }[]` per
  line. Primary goalkeepers come first; secondary goalkeepers are appended.
- `CallupGroupChips` (`src/views/CallupGroupChips.tsx`) measures chip widths and picks the column
  count with `callupColumns`: all chips when they fit the width, else `ceil(n / 2)`. It re-measures
  on resize and after web fonts load, and scrolls a chip into view when it receives focus.
- Selection is keyed by player id, so a player shown twice (e.g. midfield and goalkeeper) is
  selected or cleared in both places at once.
- The grid lives under `.callup-group-scroller`, so `GuestMatchTab`, which reuses
  `.callup-group-chips`, keeps its wrapping layout.

## Verification
- Unit tests: `src/domain/callup.test.ts`, `src/views/CallupGroupChips.test.ts`.
- Browser (demo mode, 40 players): desktop 1280px and mobile 390px, two-row layout, horizontal
  scroll, edge fades, keyboard Tab scrolling the focused chip into view, and a secondary
  goalkeeper selected in both lines.

## Limitations
- Column count is measured in the browser; jsdom tests cover the pure column rule only.
