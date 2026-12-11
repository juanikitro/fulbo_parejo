# Mobile P1: row swipe actions and pull to refresh (backlog items 8 and 9)

## What

- Squad and History rows reveal actions with a horizontal touch/pen swipe. Left reveals the destructive action (Squad: Archivar, History: Borrar), right reveals Editar. The existing visible edit/archive/delete buttons stay as the accessible path.
- `SquadTab` and `HistoryTab` accept an optional `onRefresh?: () => Promise<void>`. When present, pulling down at the top of the page shows an indicator and refreshes on release.

## How

- `src/lib/rowSwipe.ts`: pure `createRowSwipe` (direction lock after 8 px, offset clamp, decision) plus the `useRowSwipe` hook (pointer events, touch/pen only). Thresholds: past 72 px snaps open (88 px panel, 44 px minimum buttons); past 60% of the row width triggers the action; otherwise snaps back. A vertical-first movement is left to the page scroll (`touch-action: pan-y` on the moving surface). One row open at a time (module-level registry); a tap elsewhere, a scroll, or a tap on the open row closes it, and a swipe does not produce a click.
- Actions use the existing callbacks, so archive keeps the undo toast and delete keeps the confirmation sheet owned by `App.tsx`. History rows disable both actions while `saving`.
- `src/lib/pullToRefresh.ts`: pure `createPullTracker` (only from `scrollY <= 0`, downward and vertical-first, 0.5 resistance, 70 px threshold, capped), `createRefreshRunner` (one run at a time, spinner ends on resolve and on rejection) and the `usePullToRefresh` hook (touch events, ignored inside dialogs). Because the touch pull and the row swipe lock direction independently, a horizontal gesture never pulls and a vertical one never opens a row.
- `src/views/mobile-lists.css`: styles using `--fp-*` tokens; `prefers-reduced-motion` removes transitions and the spinner animation.
- History `<li>` is now the clipping wrapper; the previous card look moved to `.history-card`.

## Verification

- Unit tests (RED first: modules missing, then GREEN): `rowSwipe.test.ts` and `pullToRefresh.test.ts` cover direction lock, thresholds, disallowed actions, top-only pull, single refresh call, spinner end on resolve/reject.
- Render tests in `SquadTab.test.tsx` and `HistoryTab.test.tsx` cover swipe markup, the kept buttons, saving state and the indicator being opt-in.
- `npx vitest run` and `npm run build` pass.

## Limits

- Gesture handlers are not exercised in a browser by these tests (Vitest runs in `node`); a real-device pass is still needed.
- The full-swipe trigger snaps the row back and calls the action; it does not animate the row off-screen.
- Mouse input is ignored on purpose; desktop uses the visible buttons.
- Pull to refresh uses touch events, so it does not work with a pen.
