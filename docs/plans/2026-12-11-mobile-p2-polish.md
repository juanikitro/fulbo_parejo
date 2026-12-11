# Mobile P2: polish (backlog items 16-22)

## What

- View Transitions for tab changes and the teams reveal.
- Re-tapping the active bottom-nav tab scrolls to the top.
- Sheet detents: short sheets open at half height, long forms at full height.
- Skeleton placeholders and optimistic archive/unarchive.
- Keyboard-aware layout (`interactive-widget=resizes-content`).
- Manifest completeness and light/dark theme colours (web and TWA).
- App badge while a built match has no saved result.

Push notifications stay out of scope. Manifest `screenshots` are added separately with real captures.

## How

| Item | Where |
|---|---|
| View Transitions | `src/lib/viewTransition.ts` (`runViewTransition`, `createViewTransition`); `App.tsx` wraps the tab setter and `makeTeams`; CSS `::view-transition-*` in `src/app.css` |
| Re-tap tab | `App.tsx` bottom-nav `onClick`; `scrollTopBehavior` returns `instant` under reduced motion; no history entry is pushed |
| Detents | `src/lib/sheetGestures.ts`: `createSwipeTracker(detent)` can return `expand`; `useSheet(onClose, ref, { detent })` |
| Skeletons | `src/views/Skeleton.tsx`, used by `TabLoader` in `App.tsx` |
| Optimistic updates | `archive` and `restorePlayer` in `App.tsx` |
| Keyboard | `index.html` viewport meta; `:has(... :focus)` rule in `src/app.css` |
| Manifest and colours | `public/manifest.webmanifest`, `index.html`, `public/theme-bootstrap.js`, `src/lib/themeColor.ts`, `android/twa-manifest.json` |
| Badge | `src/lib/appBadge.ts` (`syncAppBadge`); an effect in `AuthenticatedApp` |

### View Transitions

`runViewTransition(update)` calls `document.startViewTransition` only when it exists and
`prefers-reduced-motion` is not `reduce`; otherwise it runs `update()` directly (also if starting throws).
The callback runs `update` through `flushSync`, because the browser takes the "new" snapshot right after the
callback. The effect is a 120 ms fade-out and a 240 ms fade-in with a small vertical slide. `.bottom-nav`
and `.callup-actions` have their own `view-transition-name` with animations disabled, so the fixed bars do
not slide with the page. A dock that appears or disappears (match tab only) fades instead.

### Sheet detents

`half` opens at content height with `max-height: min(60dvh, 760px)` (`data-detent="half"`, set by the hook on
the sheet element). Dragging the handle or header up 48 px (or a flick of 0.4 px/ms over 16 px) sets
`data-detent="full"`; dragging down past the existing threshold still dismisses. Callers that do not pass a
detent keep the previous behaviour (`full`, no expand). Half: player preview sheet and confirmation sheet.
Full: player editor, result editor, rating guide, account, access, player detail. The balance explanation is
a native `<dialog>`, not a `useSheet` sheet, so it is unchanged.

### Skeletons and optimistic updates

`TabLoader` now renders `SkeletonRows`: a `role="status"` `aria-busy="true"` region with a visually hidden
label (`Cargando…` text is kept for screen readers) and decorative rows. The shimmer is disabled under
reduced motion. Archive and unarchive update the local list first; on failure the change is reverted and an
error toast is shown. The undo toast still appears only after the save succeeds, so an undo never races the
original write. Selection toggles were already local state. Repository code is unchanged.

### Keyboard

`interactive-widget=resizes-content` makes the keyboard shrink the layout viewport. Fixed bars would then sit
on the focused field, so on `pointer: coarse` devices the bottom nav and docked CTA are hidden while a text
input, textarea or select inside the page has focus.

### Manifest and colours

Added `categories`, `orientation: portrait`, `display_override: ["standalone"]` and
`launch_handler.client_mode: "navigate-existing"`. With `navigate-existing` the existing window is navigated
to the launch URL, which loads a new document, so `startupIntent` (read once at mount from `location.search`)
keeps working for shortcuts and share targets. The dark colour is the dark `--fp-bg` token `#08100b`; the
light one stays `#0d4c36`. `index.html` carries one `theme-color` meta per scheme. When the user forces a theme
(or the system changes), `applyThemeColor` rewrites every `theme-color` meta, so a forced light theme is not
overridden by the dark media meta. The TWA gets `themeColorDark`, `navigationColorDark`,
`navigationDividerColorDark` and `orientation` (see `docs/play-store.md`).

### App badge

`syncAppBadge(true)` calls `navigator.setAppBadge(1)` while a match proposal exists; `false` calls
`clearAppBadge()`. Saving a result, discarding, switching roster and archiving all discard the proposal;
unmounting (sign-out) clears it. Missing API or a rejected call is ignored.

## Verification

- `npx vitest run`: 75 files, 416 tests passing (new: viewTransition, appBadge, themeColor, Skeleton, detent
  and manifest cases; one test pins the default sheet behaviour).
- `npm run build`: passes.
- Tests run in `environment: 'node'`: pure logic and server-rendered markup are tested; the DOM hooks
  (`useSheetSwipe` expand, flushSync wiring, optimistic archive) are thin bindings checked by build and typecheck.

## Limits

- View Transitions need Chromium 111+ / Safari 18+; elsewhere the update is direct.
- The Badging API works on installed PWAs (Android/desktop Chrome, recent Safari); not in plain tabs.
- `launch_handler` is ignored by the Play TWA wrapper; it only affects the installed PWA.
- Android TWA colour/orientation changes need a regenerated bundle (see `docs/play-store.md`).
- Dock hiding relies on `:has()`; browsers without it keep the dock visible.
