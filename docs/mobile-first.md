# Mobile first

Fulbo Parejo is a **mobile-first product**. It is used on a phone, often with one hand, next to the pitch or inside a WhatsApp conversation. The installed PWA and the Play Store TWA (`android/`, see [play-store.md](play-store.md)) are the main targets. Desktop is a supported, wider layout of the same app, never the reference design.

## Rules

Every change to the UI must keep these rules. Reviewers can reject a change that breaks one.

| # | Rule | How to check |
|---|------|--------------|
| 1 | Design and verify at **390 px first**, then 320 px (no overflow), then 1280 px. | Browser at those widths, light and dark. |
| 2 | Touch targets are at least **44 × 44 px** (48 dp preferred on Android). | Inspect the element box. |
| 3 | The primary action of a screen sits in **thumb reach** (bottom third). Destructive actions are never the easiest tap. | Visual check at 390 × 844. |
| 4 | Respect **safe areas** (`env(safe-area-inset-*)`) on every fixed element. | CDP `Emulation.setSafeAreaInsetsOverride`. |
| 5 | **Hover is an enhancement**, never the only way to reveal or do something. Wrap hover styles in `@media (hover: hover)`. | Use the screen with touch emulation. |
| 6 | Every overlay can be closed with the **Android back gesture** and Escape. | Real device or `history.back()` in the console. |
| 7 | Numeric and text inputs set `inputMode`, `enterKeyHint` and `autocomplete` so the right keyboard opens. | Focus the field on a phone. |
| 8 | Motion respects `prefers-reduced-motion`; feedback (press, haptics) is short and never blocks input. | Emulate reduced motion. |
| 9 | The app shell must open **without network** and say clearly when data cannot load. | DevTools offline mode. |
| 10 | A mobile-only capability (share, vibrate, wake lock, contacts) is **feature-detected** and has a fallback. | Run on desktop Chrome and on iOS Safari. |

The visual layer that implements most of rules 1–5 and 8 is described in [plans/2026-12-10-premium-mobile-ui.md](plans/2026-12-10-premium-mobile-ui.md).

## Current state (11 December 2026)

The whole backlog below was implemented on branch `codex/mobile-first-ux` (P0, then P1, then P2). Push notifications now have a backend and one trigger (result recorded): see [push-notifications.md](push-notifications.md).

| Priority | Items | How it works |
|----------|-------|--------------|
| P0 | 1, 2, 3, 5 | [plans/2026-12-11-mobile-p0-navigation.md](plans/2026-12-11-mobile-p0-navigation.md) |
| P0 | 4 (offline shell, no roster data cached) | [plans/2026-12-11-mobile-p0-offline.md](plans/2026-12-11-mobile-p0-offline.md) |
| P1 | 6, 7, 10, 11, 12 | [plans/2026-12-11-mobile-p1-gestures.md](plans/2026-12-11-mobile-p1-gestures.md) |
| P1 | 8, 9 | [plans/2026-12-11-mobile-p1-lists.md](plans/2026-12-11-mobile-p1-lists.md) |
| P1 | 13, 14, 15 | [plans/2026-12-11-mobile-p1-launch-intents.md](plans/2026-12-11-mobile-p1-launch-intents.md) |
| P2 | 16-22 (badge only, no push) | [plans/2026-12-11-mobile-p2-polish.md](plans/2026-12-11-mobile-p2-polish.md) |

Later UI fixes (icon alignment, call-up tools row, stacked team cards on small phones): [plans/2026-12-11-ui-alignment-fixes.md](plans/2026-12-11-ui-alignment-fixes.md).

Still open:

- **Physical device pass.** Gestures were checked in Orca's browser with a mobile viewport and synthetic touch events; vibration, the native share sheet, the contact picker and wake lock need a real Android phone.
- **Play app rebuild.** Shortcuts, share target, dark colours and portrait orientation in `android/twa-manifest.json` reach the installed Play app only after a TWA regenerate, version bump and upload (see [play-store.md](play-store.md)). The web app gets them on deploy.
- **Offline data.** Offline is shell-only by design: no roster data is stored on the device (shared phones, account deletion).

## Improvement backlog

Ordered by value for the effort. Nothing here is scheduled; it is the reference list for mobile UX work. Product items from [roadmap-v1.md](roadmap-v1.md) are referenced, not repeated.

### P0: native basics (small, high impact)

1. **Back-gesture navigation.** Push a history entry per tab and per open sheet; `popstate` closes the top sheet or returns to the previous tab. Required for a TWA that behaves well on Android.
2. **Swipe down to dismiss sheets** from the grab handle and the sheet header, with velocity threshold and rubber-band. Keep the close button.
3. **Branded confirmation and undo.** Replace `window.confirm` with a bottom-sheet confirmation for irreversible actions (delete match, transfer ownership) and an **undo toast** for reversible ones (archive player, remove from callup).
4. **Offline shell.** Cache the built app shell and fonts in `sw.js`, show an offline banner, no roster data cached (privacy and account deletion). Writes stay online-only.
5. **Correct keyboards.** `inputMode="numeric"` on goals and goal difference, `enterKeyHint` on forms, and a `+ / −` stepper for goals so the keyboard is rarely needed.

### P1: mobile gestures and capabilities

6. **Drag a player between teams** (long-press to lift, drop on the other team) to swap, updating the balance gap live. Keeps the current swap dialog as the accessible path.
7. **Long-press on a player chip** for a quick preview (rating, positions, chemistry) without leaving the callup.
8. **Swipe actions on list rows** (squad player, history match): reveal edit and archive or delete, with undo.
9. **Pull to refresh** on Squad and History. The page sets `overscroll-behavior-y: none`, so this must be a custom gesture.
10. **Haptics** with `navigator.vibrate` (Android only): short tick on chip select, a pattern when teams are built and when a result is saved. Feature-detected; off under reduced motion.
11. **Screen wake lock** while the teams or pitch view is open on match day.
12. **Share teams as an image** (canvas render of the pitch) through `navigator.share({ files })`, for WhatsApp stories and groups.
13. **App shortcuts** in the manifest and TWA: "Nuevo partido", "Cargar resultado", "Plantel".
14. **Web Share Target**: share a WhatsApp list ("voy / no voy") into the app to pre-fill the callup. Supports roadmap item 5 (fast roster setup).
15. **Contact Picker API** (Chrome Android) to add several players at once, with manual entry as fallback.

### P2: polish

16. **View Transitions** between tabs and when teams are revealed.
17. **Re-tap the active tab** to scroll to top.
18. **Sheet detents**: half height for quick pickers, full height for forms.
19. **Skeletons and optimistic updates** instead of spinners on roster and history loads.
20. **Keyboard-aware layout**: `interactive-widget=resizes-content` in the viewport meta, so the docked action never covers a focused field.
21. **Manifest completeness**: `screenshots` (richer install sheet), `categories`, `orientation: portrait`, `launch_handler`, dark `theme_color` via media, and `themeColorDark` in the TWA.
22. **App badge** (`navigator.setAppBadge`) when a played match has no result yet, then **push notifications** with TWA notification delegation once roadmap item 4 exists.

## Trade-offs to keep in mind

- **Gestures need a visible alternative.** Every swipe, drag or long-press must also be reachable with a button and the keyboard, for accessibility and discoverability.
- **Horizontal swipe between tabs is not proposed.** The callup has horizontal scrollers and drag would conflict; the bottom navigation is enough.
- **iOS gaps.** Safari has no `vibrate`, no Contact Picker and no Web Share Target; the TWA is Android-only. Features must degrade silently there.
- **Offline writes are out of scope** until conflicts between collaborators are designed; offline means read-only.
- **Long sheets must scroll themselves.** `.modal-backdrop` is `position: fixed`, so a sheet taller than the viewport cannot be reached by page scroll. The base `.result-modal` sets no `max-height`/`overflow`; any sheet whose content grows with data (for example the result editor, one row per participant) needs its own class with `max-height` and `overflow-y: auto` (see `.result-editor-modal`). Without it, the save button ends up off-screen.

## Verification for mobile work

1. `npm test` and `npm run build`.
2. Browser at 390, 320 and 1280 px, light and dark, against `infra/test/release-e2e`.
3. Touch emulation for gestures; CDP for safe areas, offline and standalone mode.
4. A physical Android device with the TWA before a Play release: back gesture, keyboard, haptics and offline.
