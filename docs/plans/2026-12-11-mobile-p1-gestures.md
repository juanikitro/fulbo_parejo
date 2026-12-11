# Mobile P1: drag swap, long-press preview, haptics, wake lock, share image

Backlog items 6, 7, 10, 11 and 12 of [../mobile-first.md](../mobile-first.md).

## What changed

- **Drag between teams (6).** In the teams view, hold a player (350 ms, finger, pen or mouse) to lift the row, drag it over a player of the other team (highlighted) and release to swap them. Escape, `pointercancel` or releasing elsewhere aborts with no change. The swap goes through the same code as the swap dialog and custom mode (`swapDraftPlayers`, or the manual swap for guest matches), so the balance gap and the "adjusted" explanation update. Pinned players (fixed assignments) can neither be lifted nor be a target. The `↔` button and the swap dialog stay as the accessible path.
- **Long-press preview (7).** Holding a callup chip opens a small sheet with the name, rating ± uncertainty, positions and a "Ver ficha" button that opens the existing detail. A tap still toggles selection; a long press does not (the click that follows is swallowed). Right click (`contextmenu`) opens the same sheet.
- **Haptics (10).** `haptic('tick' | 'success' | 'warning')` in `src/lib/haptics.ts`. Used on chip select/deselect, lift and target change while dragging, swap done (tick), teams built and result saved (success). No-op without `navigator.vibrate` or under `prefers-reduced-motion`. `warning` is exported for other changes.
- **Wake lock (11).** The screen stays on while the teams/pitch view is shown and the page is visible; it is released on leave and taken again on `visibilitychange`.
- **Share as image (12).** "Compartir imagen" next to "Compartir ↗" renders both teams, labels, balance gap and app name to a 1080 px PNG and shares it with `navigator.share({ files, text })` when `canShare({ files })` allows it; otherwise it downloads `equipos.png`. Closing the share sheet is not an error.

## How it works

| Piece | File | Notes |
|-------|------|-------|
| Haptics | `src/lib/haptics.ts` | Environment injected for tests. |
| Long press | `src/lib/longPress.ts` | `createLongPress` is pure (delay 350 ms, tolerance 10 px). `useDelegatedLongPress` binds one container; chips are mapped to players by DOM position, because `CallupGroupChips` has no per-chip data. |
| Drag swap | `src/lib/dragSwap.ts` | `createDragSwap` state machine (idle, pressing, lifted) on top of `createLongPress`. `useDragSwap` binds `.team-player[data-player-id][data-team]` rows, follows the pointer with an inline transform and blocks page scroll (`touchmove`) once lifted. |
| Wake lock | `src/lib/wakeLock.ts` | `createWakeLock` (injected `navigator.wakeLock`/`document`) and `useWakeLock(active)`. |
| Image | `src/lib/teamsImage.ts` | `layoutTeamsImage` returns draw operations (pure); `drawOps` and `renderTeamsImage` are the thin canvas adapter, waiting for `document.fonts.ready`; `shareTeamsImage` shares or downloads. |
| Preview sheet | `src/views/PlayerPreviewSheet.tsx` | Uses `useSheet`, so back gesture and swipe-down work. |

Design notes:

- Moving more than 10 px before the 350 ms means the user is scrolling: the press is dropped and the page scrolls normally. Rows use `touch-action: pan-y`, `user-select: none` and `-webkit-touch-callout: none`; chips use `touch-action: manipulation`.
- The click that follows a lift or a long press is swallowed once, so a drag never opens a player sheet and a long press never toggles.
- Drag in balanced mode swaps exactly the two chosen players (like custom mode), not a "comparable" counterpart.
- The image uses fixed brand colors (canvas cannot read CSS variables) and the loaded `Archivo Black`/`Manrope` with system fallbacks; no external resources (CSP `default-src 'self'`).

## Verification

- `npx vitest run`: pure logic for haptics, long press (fires after the delay, cancels on movement, tap does not fire), drag swap (drop, early release, scroll, locked and same-team targets, cancel), wake lock (request, release, hidden/visible, unsupported/rejected), image layout and share/download fallback, and the preview sheet markup.
- `npm run build`.
- Real browser (Orca, mobile viewport, demo mode, synthetic pointer events against the dev server): chip long press opens the preview and does not toggle; tap toggles; `contextmenu` opens it; "Ver ficha" opens the detail; lift, highlight, drop swapped two players; Escape left the teams untouched; `renderTeamsImage` produced a PNG.
- Not exercised: real touch hardware, vibration, the native share sheet and an actual wake lock (not available in the test browser). They need a pass on an Android device with the TWA.

## Limits

- Haptics and wake lock depend on the device and browser (iOS Safari has no `navigator.vibrate`).
- During a drag the balance gap is not previewed live; it updates after the drop.
- Dragging works inside the teams view only; the pitch view is not draggable.
- Long-press on chips relies on DOM order inside each callup group.
