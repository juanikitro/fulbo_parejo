# Mobile P0: back gesture, swipe sheets, confirmation sheet, numeric keyboards

Backlog items 1, 2, 3 and 5 of [../mobile-first.md](../mobile-first.md). Item 4 (offline shell) is a separate change.

## What changed

- **Back gesture.** Every tab switch and every open sheet or dialog owns one history entry. Android back (TWA) or the browser back button closes the top overlay first, then returns to the previous tab, instead of leaving the app.
- **Swipe to dismiss.** Bottom sheets (below 640 px) close when dragged down from the grab handle or the header. The sheet follows the finger, then either closes or snaps back. Close buttons and Escape still work.
- **Confirmation sheet.** All five `window.confirm` calls are gone: reset rating, delete match, remove access and transfer ownership use a branded bottom sheet. Archiving a player no longer asks: it archives and shows a 5 s "Deshacer" toast.
- **Keyboards.** Goal difference and per-player goals open the numeric pad; each player gets 44 px `−`/`+` buttons (`Restar gol a {name}`, `Sumar gol a {name}`). The player form, roster name and guest name set `enterKeyHint`, `autoComplete` and `autoCapitalize`; the base rating input got `inputMode="decimal"`.

## How it works

| Piece | File | Notes |
|-------|------|-------|
| History stack | `src/lib/backStack.ts` | `createBackStack` is pure (history and `popstate` injected, so it is unit tested without a DOM). `useBackLayer`, `openModalDialog` and `useTabHistory` bind it to React and `window`. |
| Sheet gestures | `src/lib/sheetGestures.ts` | `createSwipeTracker` is the pure drag model (dismiss at 96 px, or at 0.6 px/ms after 16 px). `useSheet(onClose)` = back layer + swipe. |
| Confirmation | `src/views/ConfirmSheet.tsx` | `const { confirm, confirmSheet } = useConfirm()`; `await confirm({ title, description, confirmLabel, destructive })` resolves `true`/`false`. |
| Steppers | `src/views/GoalStepper.tsx` | `stepGoals` keeps the value in `0..2147483647`; empty counts as 0. |

Design decisions:

- Entries only carry `history.state` (`fpTab`, `fpLayer`). The URL is never touched, so the hash admin route and the invite-token `replaceState` flow are unchanged (that call now reuses `history.state` so it no longer wipes the tab entry).
- An overlay that closes by itself (button, backdrop, Escape, swipe, save) removes its own entry with `history.go(-n)` and the resulting `popstate` is ignored, so nothing navigates twice. Several overlays closing together collapse into one traversal. A strict-mode remount reuses the entry.
- A layer can refuse to close (`return false`, used while the account or access dialog is busy); its entry is restored.
- Swipe starts only on `.sheet-grab` and `.form-heading`, never on buttons or inputs, so scrolling inside the sheet is untouched. Those two zones set `touch-action: none`. The drag removes the entrance animation (its final `transform` would otherwise win over the inline drag transform). Under `prefers-reduced-motion` the snap and dismiss are instant. Mouse pointers are ignored.
- Archive uses undo because `setArchived(id, false)` exists in both repositories. Undo restores the `archived` flag only; the callup selection and fixed team assignments removed by archiving are not restored.

## Verification

- `npx vitest run`: back stack (overlay close, nested, no double navigation, collapsed releases, strict-mode remount, tab back, refusal), swipe tracker thresholds, confirmation controller and sheet markup, goal stepper and result sheet markup, and a scan that fails if `window.confirm` reappears.
- `npm run build` (type check and bundle).
- Not exercised: the project has no DOM test environment (no jsdom or Testing Library), so the React hooks and real gestures are not covered by automated tests. They need a pass in a real browser with touch emulation and, before a Play release, on an Android device with the TWA.

## Limits

- Browser forward navigation onto a stale overlay entry does nothing visible; the TWA has no forward gesture.
- Roster switch resets the tab without a history entry, so back after a switch goes to the entry recorded earlier (same tab or previous one).
- Only one undo toast at a time: archiving a second player replaces the first undo.
- Native `<dialog>` modals (team swap, balance explanation, roster dialogs, install prompt) are centred pop-ins, not bottom sheets, so they get the back gesture but not the swipe.
