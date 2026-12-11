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

## Current state (audit, 11 December 2026)

What already works:

- Touch-first visual layer: 44 px chips, docked primary action, bottom sheets, safe areas, reduced motion, standalone metas (`src/app.css`).
- `navigator.share` with clipboard fallback for the match summary (`src/App.tsx`).
- Install guidance and `beforeinstallprompt` handling (`src/lib/pwaInstall.ts`, `src/views/InstallPrompt.tsx`).

Gaps found in the code:

| Gap | Evidence | Impact |
|-----|----------|--------|
| No navigation history. Tabs are React state (`type Tab`, `setTab`), dialogs use `showModal()` without a history entry. | `src/App.tsx` | In the TWA, the Android back gesture **closes the app** instead of closing a sheet or returning to the previous tab. |
| The sheet grab handle is decorative. | No touch or pointer handlers in `src/`. | Users try to swipe a sheet down and nothing happens. |
| Destructive actions use `window.confirm`. | Reset rating, archive player, delete match, remove access, transfer ownership in `src/App.tsx`. | Native browser dialog, off-brand, with the page URL in the title inside the TWA. |
| The service worker only installs. | `public/sw.js` | No offline shell; the TWA shows a browser error page without network. |
| Goal inputs lack `inputMode`. | Result sheet in `src/App.tsx` | The full keyboard or tiny steppers open instead of the numeric pad. |
| No app shortcuts, screenshots or dark theme colour. | `public/manifest.webmanifest`, `android/twa-manifest.json` (`shortcuts: []`, `themeColorDark` equals light). | Poorer install sheet, no long-press shortcuts, light status bar in dark mode. |
| No haptics, wake lock, badging or notifications. | No usage in `src/`. | The app feels like a web page, not an app. |

## Improvement backlog

Ordered by value for the effort. Nothing here is scheduled; it is the reference list for mobile UX work. Product items from [roadmap-v1.md](roadmap-v1.md) are referenced, not repeated.

### P0: native basics (small, high impact)

1. **Back-gesture navigation.** Push a history entry per tab and per open sheet; `popstate` closes the top sheet or returns to the previous tab. Required for a TWA that behaves well on Android.
2. **Swipe down to dismiss sheets** from the grab handle and the sheet header, with velocity threshold and rubber-band. Keep the close button.
3. **Branded confirmation and undo.** Replace `window.confirm` with a bottom-sheet confirmation for irreversible actions (delete match, transfer ownership) and an **undo toast** for reversible ones (archive player, remove from callup).
4. **Offline shell.** Cache the built app shell and fonts in `sw.js`, show an offline banner, keep the last loaded roster readable. Writes stay online-only.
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

## Verification for mobile work

1. `npm test` and `npm run build`.
2. Browser at 390, 320 and 1280 px, light and dark, against `infra/test/release-e2e`.
3. Touch emulation for gestures; CDP for safe areas, offline and standalone mode.
4. A physical Android device with the TWA before a Play release: back gesture, keyboard, haptics and offline.
