# Premium mobile UI layer

The app now reads as one deliberate, touch-first product in the browser and as an installed PWA. Brand fonts actually load in production, the main action sits in thumb reach, sheets slide up from the bottom, and every control answers touch with a small, consistent motion. No behavior, data or API changed.

## Quick path

1. `src/app.css` is the entry stylesheet (imported by `src/main.tsx`). It loads `styles.css` into `@layer legacy` and adds the visual layer unlayered on top.
2. Change a colour, radius, shadow or easing through the `--fp-*` tokens at the top of `app.css`; dark mode redefines the same tokens under `html[data-theme='dark']`.
3. Verify with `npm test`, `npm run build`, then the synthetic fixture in `infra/test/release-e2e` at 390, 320 and 1280 px, light and dark.

## Decisions

| Topic | Decision | Why |
|-------|----------|-----|
| Fonts | Self-hosted with `@fontsource/manrope`, `@fontsource/archivo-black`, `@fontsource/dm-mono` (exact versions). The Google Fonts `@import` was removed. | The production CSP (`default-src 'self'`, `style-src 'self'`) blocked Google Fonts, so production fell back to system fonts. Verified in the fixture: `document.fonts` was empty before and lists Manrope, Archivo Black and DM Mono after. |
| Cascade | `styles.css` lives in `@layer legacy`; the new rules are unlayered. | Unlayered rules always win, so the old `html[data-theme='dark'] .x` selectors need no specificity fights. **Caveat:** when a new rule sets a component's base look, it must also restyle that component's states (for example `.player-chip.selected`), because a layered state rule can no longer beat it. |
| Primary action | Below 720 px, "Armar equipos" and the custom-mode toggle dock in a glass bar above the tab bar (or at the bottom for shared-roster players). | One action, always reachable with a thumb. The shell gets extra bottom padding through `:has()` so nothing hides under it. |
| Callup | Position groups stack vertically and chips wrap. Chips are 44 px tall and a check badge pops in on selection. | The old horizontal scroller cut groups off at 390 px. |
| Header | Icon buttons are 42 px chips; on phones they form a right-aligned 3-column grid next to the brand. Emoji and text glyphs (🔗, `i`, ✏️, 🗃️, 🗑️, 🛠️) are swapped for line icons with CSS masks. | Same accessible names, one icon language, no JSX change in shared lines. |
| Tab bar | Real SVG icons (`NavIcon` in `App.tsx`), `aria-current="page"` and a sliding-pill active state. | Emoji rendered differently on every platform. |
| Sheets | Modals become bottom sheets with a grab handle below 640 px; native dialogs pop in. | Native mobile pattern, keeps forms in thumb reach. |
| Motion | Tab views rise once on mount; teams slide in from their sides with staggered rows; pitch players pop; buttons step on hover and press on click. `prefers-reduced-motion` turns all of it off. | Feedback without scroll-linked effects. Views that contain the fixed dock only fade, because a transform would break `position: fixed`. |
| PWA | `viewport-fit=cover`, safe-area insets on shell, toast, dock and tab bar, Apple and Android standalone metas, `overscroll-behavior: none`, and a manifest/background colour matching the new ground. | The installed app respects notches and the home indicator. |
| Font inlining | `vite.config.ts` sets `build.assetsInlineLimit` so `.woff`/`.woff2`/`.ttf`/`.otf` files are never inlined. | Vite inlines assets under 4 KiB as `data:` URIs, and the CSP `font-src` does not allow `data:`. The small non-Latin subsets were blocked (8 console errors) until this change. |
| Matchday controls | After rebasing on the matchday work, "Fijar jugadores", its Claro/Oscuro toggles, "Añadir invitado" and the historical "Jugadores del partido" substitutions use the same pill buttons, selected green and surface tokens. | The new controls had no base style ("Asignar desde el plantel" rendered as a grey system button). |
| Restraint (Hallmark audit) | Exponential ease-out instead of overshoot springs; only teams and pitch use a staggered reveal (squad and history lists just appear); no coloured glows in dark mode; the focus ring is never animated; position labels in sentence case instead of tracked mono caps; two-button sheet rows never wrap a label. | Motion and glow everywhere read as generated. One orchestrated moment reads as designed. |

## Verification

- `npm test`: 31 files, 148 tests passed. `npm run build`: passed.
- Orca browser against `infra/test/release-e2e` (synthetic owner and player actors, production-equivalent CSP): match, teams, pitch, result sheet, squad, history, player sheet, help sheet, roster-switch dialog, landing, shared-roster player view. Checked at 390 and 1280 px in light and dark, and at 320 px for overflow (none) and header collisions (fixed).
- Real pointer clicks on the docked CTA and tab bar; keyboard Tab + Enter switches tabs with a visible focus ring.
- PWA (Playwright over CDP, because Orca's browser cannot emulate it): `Page.getAppManifest` returns no errors, `Page.getInstallabilityErrors` returns none, and the service worker registers. With `Emulation.setSafeAreaInsetsOverride` (notch 47 px, home bar 34 px) at 390×844, the header starts at y=53, the tab bar ends at y=810 (exactly above the home bar), and the dock sits above the tab bar at 668–736. No horizontal overflow, no font load errors, no console errors apart from the expected 403 on admin metrics for a non-admin actor.
- Standalone app window: a throwaway Chrome profile opened the fixture with `--app`. In that window `matchMedia('(display-mode: standalone)')` is true and the standalone rules apply on their own (`user-select: none`). The install button hides itself, and match, callup with the docked CTA, squad and history render without overflow, font errors or exceptions. The profile and browser were closed and deleted afterwards.

## Known limits

- Not checked on a physical iPhone/Android. Stable Chrome 158 does not expose CDP `PWA.install`, so the standalone check used a Chrome `--app` window (see Verification), not an OS-level install.
- design-taste-frontend gate (run with the user's authorization on the built landing, the only screen reachable without signing in): `GATE: FAIL` at round 2 of 3. Fixed: the hidden sticky sign-in button took keyboard focus. Waived with reasons: the wordmark h1 read as a run-on sentence, the theme button read as a menu, and the Google logo's contrast. Left open on purpose: the remaining findings ask for the kit's marketing-page structure (`.wrap` containers, one-screen sections, a dealt motion moment, a visual in every section). That would be a landing redesign, which is outside this task.
- Uppercase eyebrows such as `1 · CONVOCATORIA` are written that way in the JSX copy and were left unchanged.
- Pitch avatars can overlap when two players share a position. That comes from `pitchCoordinates`, not from the styles.
- Selecting the first player still inserts "Fijar jugadores" above the chips and shifts them. The parallel `matchday-ux` work makes that control always visible, which removes the shift.
- Admin screens keep their previous look apart from the shared tokens and fonts.
