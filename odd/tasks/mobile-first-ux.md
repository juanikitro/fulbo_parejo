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
| T3 | S5 | delegated writer (parallel with T4; owns App.tsx) | done | c5d6477 |
| T4 | S6 | delegated writer (parallel with T3; views only, parent wires App.tsx) | done | 6983c55, c5d6477 |
| T5 | S7 | delegated writer | done | 8301fe1 |
| T6 | S8 | delegated writer | done | 99a8134 |
| T7 | S9 | coordinator inline | done | 750cb5c, 8876b58 (merged in ac37e32) |

## Log

- L1 (2026-12-11, user): "orquesta el desarrollo de las 3 propuestas, empezando por 0, desp 1 y ultimo 2. al final integra todo, mergea y despliega"
- L2: route evidence. Writers delegated for context (22 items, `src/App.tsx` 1236 lines) and parallelism where edit surfaces are disjoint (T1 owns `App.tsx`; T2 owns `public/sw.js` and new offline files). Baseline: 53 files / 278 tests passing on `origin/main` be79d69.
- L3: T2 review fix by parent: `sw.js` no longer caches the HTML fallback Caddy returns for a missing `/assets/*` file (test added). Risk T2: item 5 (service worker intercepts navigations).
- L4: P0 browser smoke (Orca, demo mode, 390x844 mobile): tab switch + back returns to previous tab; edit sheet closes on back (state restored); touch swipe of 250 px on `.sheet-grab` dismisses; archive shows "Juani archivado. Deshacer" and undo restores (12→8→9 cards). One Orca trusted click did not register once and was not reproducible afterwards. Note: the repo tests run in `environment: 'node'` (no jsdom); writers test pure logic plus thin React bindings.
- L5: P1 browser smoke: partial row swipe snaps to -88 px showing "Archivar"; pull from top shows "Soltá para actualizar" and refreshes; shared WhatsApp list `?share_text=` selected Juani, Santi, Lucho, excluded "Pato no voy", reported "Sin coincidencia: Pedro"; "Compartir imagen" downloaded `equipos.png` (rendered both teams and gap 0.20).
- L6: P2 browser smoke: re-tap active tab scrolled 406→0 without a history entry; chip long-press opened the half-height preview (274 px) without toggling selection; viewport has `interactive-widget=resizes-content`; no horizontal overflow at 320 and 1280 px; clean console on fresh load.
- L7: independent verifier (feature end, items 3 and 5): S1, S2, S4, S5, S6, S8 met; S3, S7 partial due to two blockers, both fixed by parent: (B1) `Dockerfile.web` build stage lacked `android/twa-manifest.json` that `manifest.test.ts` imports, so `npm test` inside the Railway build would fail — added the COPY and confirmed with `docker build --target build` (exit 0); (B2) `sw.js` stored any navigation response as the shell — now only `text/html`, not redirected; regression test RED on the previous `sw.js`, GREEN now (fake cache keys normalized like the real Cache API). Non-blocking, accepted: single-slot undo toast, archived player stays selected until the save returns, fixed cache name.
- L8: parent fixes found in the browser: wrapped pitch share buttons lost the base button style (selector added); the callup fade animation made `.callup` a stacking context that let the result panel cover the docked CTA (pre-existing on main; `.match-flow > .callup` lifted with `z-index: 3`). Manifest `screenshots` added from real 390x844 captures with a test that the files exist. Suite: 75 files / 418 tests; build OK.
- L9: merged `origin/main` (growth features: guest mode, public match page, WhatsApp list import, 1-100 scale) into the branch without rewriting history. Conflicts resolved in `App.tsx` (10 hunks: kept main's scale/guest/match-details/list-import/player-card code plus this branch's keyboards, undo toast, preview sheet, contact queue, share-image buttons), `app.css` (both appended sections; restored a `}` lost at the junction), `main.tsx`, `RatingAssessment.tsx`, `SquadTab.tsx` (scale type). Main's new guest discard `window.confirm` moved to the confirmation sheet (caught by the no-`window.confirm` test). Share target now opens main's WhatsApp list review prefilled (`importText` → `initialText`) and the duplicate `sharedList.ts` parser was removed (tests RED then GREEN). Suite 93 files / 524 tests; build OK.
- L10: post-merge browser smoke: share target opens main's list review prefilled (3 in roster, Pedro new); main's list import sheet lacked the back hook, so back left the document (would close the TWA) — wired `useSheet` (stays open while applying) and added a static guard test that every `modal-backdrop`/`showModal` component uses `useSheet`/`useBackLayer` (RED on WhatsAppListImport, GREEN after). Back now closes it and stays on Nuevo partido. Docker build stage after merge: exit 0. Suite 93 files / 525 tests.
- L11: delivery. PR #106 merged as `ac37e32`. The first CI run hung for over 40 minutes in "Build both Railway release images" after 44 of 92 test files; it did not reproduce locally or in Linux containers with 2 and 4 CPUs (5 of 5 runs passed), and the rerun passed. Railway deployment `e2dfe244` for `ac37e32` reached SUCCESS. Production checks: the new `sw.js` is served and registers cache `fulbo-shell-v1`; the manifest serves 3 shortcuts, `share_target`, 2 screenshots and `launch_handler`; `/screenshots/callup.png`, `/shortcut-96.png` and `/.well-known/assetlinks.json` return 200; console clean. Still open: a physical Android pass (vibration, native share sheet, contact picker, wake lock) and a TWA rebuild and Play upload to pick up the new manifest fields. Push notifications stay out of scope.
