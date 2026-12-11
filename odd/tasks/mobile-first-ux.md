# Mobile-first UX (P0, P1, P2)

Objective: implement the backlog in `docs/mobile-first.md` in priority order, integrate, merge to `main` and deploy. Branch `codex/mobile-first-ux` (worktree `C:/Users/Juanito/Repos/worktrees/fulbo-matchmaking/mobile-first`). Delivery: single PR. Test runner: `npx vitest run` (Vitest + Testing Library, jsdom), build `npm run build`.

## Specs

Source of truth for each item: `docs/mobile-first.md`, section "Improvement backlog" (numbers 1-22) and "Rules" (1-10). Every gesture keeps a visible button/keyboard alternative; mobile APIs are feature-detected with fallback; `prefers-reduced-motion` disables motion and haptics.

- S1 (P0 items 1-2): Android back gesture closes the top open sheet/dialog, then returns to the previous tab; sheets close by swiping down from the grab handle/header.
- S2 (P0 item 3): no `window.confirm`; irreversible actions use a branded confirmation sheet; reversible ones (archive player) use an undo toast where the data layer allows it, else the confirmation sheet.
- S3 (P0 item 4): offline app shell. The installed app opens without network and shows an offline banner. Writes stay online-only. Assumption: no roster data cached offline (privacy on shared devices and account deletion); recorded as a limitation.
- S4 (P0 item 5): numeric keyboards (`inputMode`, `enterKeyHint`) and `+/−` steppers for goals.
- S5 (P1 items 6-7, 10-12): drag a player between teams to swap (live balance), long-press chip preview, haptics, wake lock on teams/pitch, share teams as image.
- S6 (P1 items 8-9): swipe actions on squad/history rows with undo or confirm; pull to refresh on Squad and History.
- S7 (P1 items 13-15): manifest + TWA shortcuts, Web Share Target to pre-fill callup from a shared list, Contact Picker to add players.
- S8 (P2 items 16-22): View Transitions, re-tap active tab scrolls to top, sheet detents, skeletons/optimistic updates, `interactive-widget=resizes-content`, manifest completeness (screenshots, categories, orientation, launch_handler, dark theme color, TWA `themeColorDark`), app badge for a match without result. Push notifications stay out of scope (no roadmap item 4 backend yet).
- S9: integrate, PR, merge to `main`, verify production deploy.

## Tasks

| ID | Specs | Route | Status | Commit |
|----|-------|-------|--------|--------|
| T1 | S1, S2, S4 | delegated writer (parallel with T2) | done | 45ca39a |
| T2 | S3 | delegated writer (parallel with T1) | done | 23e8798 |
| T3 | S5 | delegated writer (parallel with T4; owns App.tsx) | in progress | |
| T4 | S6 | delegated writer (parallel with T3; views only, parent wires App.tsx) | in progress | |
| T5 | S7 | delegated writer | pending | |
| T6 | S8 | delegated writer | pending | |
| T7 | S9 | coordinator inline | pending | |

## Log

- L1 (2026-12-11, user): "orquesta el desarrollo de las 3 propuestas, empezando por 0, desp 1 y ultimo 2. al final integra todo, mergea y despliega"
- L2: route evidence. Writers delegated for context (22 items, `src/App.tsx` 1236 lines) and parallelism where edit surfaces are disjoint (T1 owns `App.tsx`; T2 owns `public/sw.js` and new offline files). Baseline: 53 files / 278 tests passing on `origin/main` be79d69.
- L3: T2 review fix by parent: `sw.js` no longer caches the HTML fallback Caddy returns for a missing `/assets/*` file (test added). Risk T2: item 5 (service worker intercepts navigations).
- L4: P0 browser smoke (Orca, demo mode, 390x844 mobile): tab switch + back returns to previous tab; edit sheet closes on back (state restored); touch swipe of 250 px on `.sheet-grab` dismisses; archive shows "Juani archivado. Deshacer" and undo restores (12→8→9 cards). One Orca trusted click did not register once and was not reproducible afterwards. Note: the repo tests run in `environment: 'node'` (no jsdom); writers test pure logic plus thin React bindings.
