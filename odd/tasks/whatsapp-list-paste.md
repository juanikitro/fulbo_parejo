# WhatsApp list paste (build the call-up from a pasted WhatsApp list)
Branch: `juanikitro/whatsapp-list-paste` from `main` (`3973f49`). Delivery strategy: ask-on-risk; local commits only (no push/PR/deploy). Runner: Vitest (`npm run test`), `npm run build`. No migration (creation reuses `createPlayer`).

## Specs
- S1 — “Pegar la lista de WhatsApp: en los grupos la convocatoria se arma con una lista numerada ("1. Juan, 2. Pedro…"). La idea es pegar ese texto en la app y que arme la convocatoria sola, creando a los jugadores que todavía no existen.”
- S2 — “Ademas debe ser un mecanismo por boton, no reemplazar el mecanismo de eleccion por defecto”. A button in the call-up panel opens the paste flow; chip selection, fixed assignments and the guest editor stay exactly as they are.
- S3 — Parser handles real WhatsApp formats: numbered (`1. Juan`, `1- Juan`, `1) Juan`), bullets, emojis, trailing notes (`Juan (arquero)`, `Juan ✅`, `Juan +1`), empty numbered slots (`7.`), headers like "Lista jueves 21hs", a "Suplentes" section, duplicates, mixed case and accents.
- S4 — “Tambien de identificar si un jugador se anoto con un nombre distinto (entonces debe de proponer si alguno se le parece mucho, por ejemplo Juan o Juani)”. Exact normalized match → auto-selected; similar (prefix/diminutive, nickname, edit distance, initials like "Juan P.") → candidates the organizer confirms or rejects; never silently merged; several similar → pick among them.
- S5 — “debe estar bien cubierto el tema de crear jugadores nuevos”. Unknown names: create as roster player (name editable, initial rating via `src/domain/initialRating.ts`), or add as match guest, or ignore. Batch-friendly.
- S6 — Review step before applying with summary matched / to confirm / new / guests / ignored; applying selects those players (creating new ones first). Team size rules already in the app are respected (matchmaking requires ≥2; no maximum exists).
- S7 — Parser and matcher are pure and fully unit tested in `src/domain/`. Works in demo mode.

Assumptions (A#):
- A1 — Suplentes (`Suplentes`, `Reservas`, `Banco`, `Lista de espera`) are parsed and shown, but default to “Ignorar”; the organizer can switch any of them on. Lines after `Bajas` / `No van`, or marked ❌ / `~tachado~`, are “out” and default to ignore.
- A2 — `Juan +1` yields Juan plus an extra line “Invitado de Juan” defaulting to match guest.
- A3 — Applying replaces the current call-up (players not on the list are unmarked) except players with a fixed team assignment, which stay. Guests not on the list are unmarked, not deleted.
- A4 — New players share one quick initial rating (number mode, default the roster mean, confidence “Poco seguro”), each row can override the number and set a preferred position. Icon/color are auto-assigned from the catalog. Fine-tuning (compare/votes, icon) stays in the existing player editor.
- A5 — Only active players are matched; archived players are never proposed (limitation).
- A6 — Creation runs sequentially through the existing `createPlayer`; on partial failure the created ones become matched rows and failed rows stay with their error, the dialog stays open.

## Tasks
- T1 · S3 S7 · inline · `src/domain/whatsappList.ts` parser + tests · status: done (RED: module missing; GREEN 14 tests) · commits c76d478, slice 2
- T2 · S4 S7 · inline · `src/domain/callupListReview.ts` matcher + decisions/summary/apply plan + tests · status: done (RED: module missing; GREEN 18 tests) · commits c76d478, slice 2
- T3 · S2 S5 S6 · inline · `src/lib/callupListCreate.ts`, `src/views/WhatsAppListImport.tsx`, App wiring, CSS, tests · status: done (4 + 4 tests; browser journey) · slice 3
- T4 · all · inline · `docs/plans/2026-12-11-whatsapp-list-paste-design.md`, browser check + screenshots · status: done · slice 4

## Log
- L1 (2026-12-11, verbatim): “Pegar la lista de WhatsApp: en los grupos la convocatoria se arma con una lista numerada ("1. Juan, 2. Pedro…"). La idea es pegar ese texto en la app y que arme la convocatoria sola, creando a los jugadores que todavía no existen.” Plus: “Sobre 1. empeza su planificacion, debe estar bien cubierto el tema de crear jugadores nuevos. Tambien de identificar si un jugador se anoto con un nombre distinto (entonces debe de proponer si alguno se le parece mucho, por ejemplo Juan o Juani). Ademas debe ser un mecanismo por boton, no reemplazar el mecanismo de eleccion por defecto”
- L2: Route: all inline (one understood feature; no writer reason). Risk: none of items 1-5 (no migration, no RLS, no public contract change; reuses `createPlayer`). `design-taste-frontend` loaded; its scope is marketing sites, so only its general rules (one system, tap size 44px, hover/press, keyboard) apply; its headless gate is not run.
- L3: Docker Desktop refused to mount this worktree path (`mkdir /run/desktop/mnt/host/c/Users/Juanito/Repos: file exists`); per the brief, Node runs natively (v24.13.0). Docker settings untouched.
- L4: Browser (Orca, demo, 1440 and 390, dark + light). Findings fixed: initial's dot was dropped ("Juan P" → "Juan P."); every pending row repeated an alert (now badge + border only); resolved similar rows kept "¿Quién es?" (now "Confirmado"); focus now returns to the trigger on close. Added: a note mentioning arquero/portero pre-selects PO for a new player (RED observed first).
- L5: Verified: `npm run test` 290 passed, `npm run build` OK. Applied list in demo → 9 roster + 1 guest selected, 3 players created with σ 1.5 (10 scale, "Poco seguro"), override 7.5 and PO kept, teams built. Not verified: partial-failure UI path in a browser (demo cannot fail creation; helper unit-tested). `design-taste-frontend` gate not run (policy).
