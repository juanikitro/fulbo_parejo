# Public match page + venue and time (read-only shared match link)
Branch: `juanikitro/public-match-page` from `main` (`3973f49`). Delivery strategy: ask-on-risk; local commits only (no push/PR/deploy). Runner: Vitest (`npm test`), `npm run build`, SQL tests on disposable `postgres:17-alpine` in Docker (bootstrap `infra/test/roster-roles/bootstrap.sql` + full migration chain).

## Specs
- S1 — Public link: “Link del partido sin necesidad de login: además de la imagen, compartir un link a una página pública de solo lectura con los equipos y la cancha, más un botón "Armá el partido de tu grupo".” The organizer creates the link from where the match is shared today (pitch panel), can copy/share it and can deactivate it.
- S2 — Privacy: “Riesgo: toca la privacidad del plantel. La página debería mostrar solo los nombres del partido, nunca las valoraciones.” Data is exposed only through a dedicated `security definer` function returning minimal fields; RLS denial tests; token unguessable (no sequential ids), revocable and expiring; no roster ids, account ids/emails, ratings, sigma or other roster players leak.
- S3 — Venue and time: “añadi otra mejora que sea opcional para poner la cancha y el horario, entonces el partido queda tipo "El Globito - 21hs - ..." con los equipos, queda mas profesional”. Optional venue, date and kickoff time; header like `El Globito · 21hs · Jueves 12/12`; also in the shared image (`src/lib/matchShare.ts` / `shareMatch`) and the share text when present.
- S4 — “Lectura de la cancha”: “ahi se tiene que vender humo.” Persuasive, fun, pro-sounding copy (balance verdict, projected closeness, key duels, team strengths by position and chemistry) derived from the matchmaking proposal/explanation and chemistry, with no numeric rating, sigma or roster data beyond names.
- S5 — Growth CTA: strong “Armá el partido de tu grupo” leading to the landing/sign-up; Open Graph preview for the link (title with venue/time if feasible).
- Assumptions (recorded, autonomous decisions):
  - A1 Snapshot, not live link: the share stores a frozen lineup (names, icon, color, assigned position) at creation; later roster edits never propagate and nothing links back to player ids.
  - A2 The reading is stored as closed enums (`verdict`) plus same-team name pairs (chemistry partnerships); all copy is rendered by the public page from those enums. No free text except player/guest names, team names and venue → no phishing/defacement text on our domain. Duels and team traits are derived on the page from positions only.
  - A3 Token: 128-bit random hex in the URL (`/partido/<32 hex>`), only its SHA-256 is stored (same as roster invitations). Expiry: 7 days after the match date, or 14 days after creation without date; capped at 60 days. Revocable by the roster's managers. At most 30 links per roster per rolling 24 h.
  - A4 Roster name is NOT exposed (only “names of the match”). Player order inside each team is by line then name, never by rating.
  - A5 OG: a per-match OG title would need server-side rendering (the web service is static Caddy). Ship a dedicated static `partido.html` (same bundle) with match-oriented OG title/description for `/partido/*`; the venue/time appears in the page title at runtime and in the share text that accompanies the link. Documented limitation.
  - A6 Route lives in a new `src/lib/publicMatchRoute.ts` (the brief's `src/lib/publicRoutes.ts` does not exist on `main`); the public page is mounted from `main.tsx` before `App`, so `App.tsx` changes stay limited to the share flow.

## Tasks
- T1 · S2 S3 A1-A4 · inline (high risk: item 2 security/RLS, item 3 new RPC contract, item 5 archive contract) · migration `supabase/migrations/20261212100000_public_matches.sql` + `supabase/tests/public_matches.sql` + archive contract · status: pending
- T2 · S3 S4 A2 A4 · inline · domain `src/domain/publicMatch.ts` (snapshot, reading, header formatting) + `src/lib/matchShare.ts` header text + tests · status: pending
- T3 · S1 S5 A5 A6 · inline · repository/demo, public page view, route, share dialog in pitch panel, image header, OG page, Caddy rewrite · status: pending
- T4 · S1-S5 · inline · docs, full suite, build, browser screenshots desktop/mobile + keyboard · status: pending

## Log
- L1 (2026-12-11, verbatim): “Link del partido sin necesidad de login: además de la imagen, compartir un link a una página pública de solo lectura con los equipos y la cancha, más un botón "Armá el partido de tu grupo". Por qué crece: cada partido compartido muestra la app a unas 10 personas, y algunas organizan otro grupo. Riesgo: toca la privacidad del plantel. La página debería mostrar solo los nombres del partido, nunca las valoraciones.” Plus: “Sobre el 2. empeza su planificacion. ahi se tiene que vender humo. hablando de "lectura de la cancha", añadi otra mejora que sea opcional para poner la cancha y el horario, entonces el partido queda tipo "El Globito - 21hs - ..." con los equipos, queda mas profesional”
