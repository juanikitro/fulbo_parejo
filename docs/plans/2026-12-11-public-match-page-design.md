# Public match page, venue and time

An organiser can now share a login-free, read-only page for the match: both teams, the board and a "Lectura de la cancha" that sells the matchup, with a strong "Armá el partido de tu grupo" button. The match can also carry an optional venue, date and kickoff time ("El Globito · 21hs · Jueves 17/12"), shown on that page, on the shared image and in the share text. Every shared match shows the app to about ten people; the button turns some of them into organisers. The page shows only the names of the match, never ratings.

## Quick path (organiser)

1. Build the teams in **Nuevo partido**.
2. In **2 · Pizarra**, optionally fill **Cancha**, **Día** and **Hora**. The header preview appears under the fields.
3. A single **Compartir** button under the pitches (it replaced "Compartir ↗", "Compartir imagen" and "Crear link del partido"). It creates `/partido/<token>` (or reuses the current one), copies the link to the clipboard and opens the share sheet with the teams image (`equipos.png`: the team cards plus both pitches with every player in the spot the app's board gives them, restored on 2026-12-12 after the single-button change had dropped it) and a text that starts with the venue/time line and ends with "Mirá el partido: <link>".
4. Some apps drop the text when an image is shared (WhatsApp on iOS, for one), and the web can't tell. So the link is always copied first and a toast says so: "El link del partido también quedó copiado, por si no aparece en el mensaje." Without file sharing the image is downloaded and the toast says the link was copied.
5. After sharing, the block shows the active link and **Desactivar link**. If teams, venue or time change, the next **Compartir** creates a new link. Guests, demo without a roster or users without manage permission share only the image. If link creation fails, the image is still shared and a toast explains it.

## What the visitor sees (`/partido/<token>`)

| Section | Content | Source |
|---|---|---|
| Hero | Venue as title (or "Así quedaron los equipos"), time and weekday chip, both teams with icon, colour and position | Snapshot |
| Pizarra | Both formations on the pitch, same geometry as the app | Snapshot positions |
| Lectura de la cancha | Verdict headline and tagline, forecast (with a favourite, a spicy line about it, see [Favourite](#favourite)), up to three key duels, one identity per team, chemistry partnership | `reading` enums + positions |
| Close | "Armá el partido de tu grupo" → `/` (landing and Google sign-up) | Static |
| Footer | "Esta página muestra sólo los nombres del partido. Las valoraciones del grupo son privadas." | Static |

Expired, revoked or malformed links show "Este partido ya no está disponible" with the same call to action.

## Favourite

Added 2026-12-12 (migration `20261212160000_public_match_favourite.sql`). The link now sells "lo esperado" without giving any number away.

| Topic | Decision |
|---|---|
| What is stored | `reading.favourite`: `null` or exactly `{ "team": 0 \| 1, "edge": "leve" \| "claro" \| "amplio" }`. Readings without the key (older links and cached clients) stay valid. Margins, means or any extra key are rejected by `public_match_valid_reading` (`supabase/tests/public_match_favourite.sql`). |
| How it is computed | On the organiser's client, from the same forecast as the private "Qué se espera" panel (`forecastProposal`, 0.15 goals per rating point of team-mean difference). Buckets by expected margin: under 0.375 goals no favourite (the cut between "parejo" and "picante", 2.5 points per player, so the verdict never says "nadie llega de favorito" next to a favourite), 0.375–1 `leve`, 1–2 `claro`, 2 or more `amplio`. Only managers' matches carry one. |
| Page copy | The forecast line becomes "Pronóstico: …": `leve` "X llega con un toque de ventaja en los papeles… pero los papeles no juegan. Y huele el batacazo.", `claro` "X llega con chapa de favorito. Y sale a romper el pronóstico y a callar bocas.", `amplio` "X es candidato firme. Si Y da el golpe, es el batacazo del año." For a "calcado"/"parejo" verdict with a favourite the tagline becomes "Equipos armados con lupa, pero los papeles ya eligieron favorito." |
| Share text | The same line, prefixed with 🔥, goes right before "Mirá el partido: <link>". |
| Privacy trade-off | The organiser chose it: visitors learn which team the ratings favour and roughly by how much, never a mean, a margin or anything per player. The OG preview stays static (no server rendering). |

## Design decisions

| Topic | Decision | Why |
|---|---|---|
| Snapshot | The link stores a frozen lineup: name, icon, colour, assigned position, secondary flag, guest flag. No ids. | Later roster edits never leak; nothing links back to players. |
| Order | Players are ordered by line, then name. | The team order in the app follows ratings; the snapshot must not reveal ranking. |
| Reading | Stored as closed enums: `verdict` (`calcado`, `parejo`, `picante`) and, per team, an optional pair of teammates' names. All copy lives in `src/domain/publicMatch.ts`. Duels and team traits are derived on the page from positions only. | No free text on our domain except names, team names and venue (no phishing/defacement surface). No number ever leaves the app. |
| Verdict | Gap of summed ratings per player of the larger team: `< 0.75` calcado, `< 2.5` parejo, else picante. Mixed (guest) matches read as parejo. Never names a favourite. | Coarse, positive, sells the balance without exposing ratings. |
| Partnership | Teammates' pair with positive chemistry and at least `CHEMISTRY_CONFIDENCE_MATCHES` shared matches, best score. | Only proven chemistry, no numbers. |
| Token | 128-bit random hex; only its SHA-256 is stored (same as roster invitations). | Unguessable; a database leak does not reveal live links. |
| Expiry | 8 days after the match date (start of day), or 14 days after creation without a date; at least 1 day, at most 60. Dates are accepted from 2 days ago to 60 days ahead. | Live through the match week, then disappear. |
| Revocation | Managers of the roster (`can_write_roster`) can deactivate a link. | Organiser keeps control. |
| Abuse limit | 30 links per roster per rolling 24 h (`54000`). | Caps spam on our domain. |
| Roster name | Not exposed. | "Only the names of the match." |
| Venue/time | Stored as wall-clock `date` + `time`, no timezone. | Visitors are in the same city; no conversion surprises. |
| Open Graph | The static web service cannot render per-match tags. The build emits `dist/partido.html` (index.html with match share tags) and Caddy serves it for `/partido/*`. The page sets `document.title` to the header at runtime. | Per-match OG titles need server rendering; out of scope. |
| Route | `/partido/<token>` is resolved in `src/main.tsx` (`src/lib/publicMatchRoute.ts`) before `App` mounts. | The private app never mounts on the public page; `App.tsx` only gains the share controls. |

## Security model

- Table `fulbo_parejo.public_matches`: RLS on, no policy, no grant to any client role.
- `create_public_match(roster, venue, date, time, lineup, reading)` and `revoke_public_match(token)`: `security definer`, `authenticated` only, require `can_write_roster`. Inputs pass strict validators (exact key sets, enums, lengths, colour format, partnership names must be teammates).
- `get_public_match(token)`: `security definer`, `anon` and `authenticated`. Returns only `venue`, `kickoffDate`, `kickoffTime`, `lineup`, `reading`, `expiresAt`, and nothing for unknown, revoked or expired tokens.
- **Anon schema access.** PostgREST serves only `fulbo_parejo`, so `anon` needs `USAGE` on it. Before granting it, the migration strips every other anon privilege: no table or sequence rights, and any function executable through `PUBLIC` is regranted to `authenticated` and `service_role` and revoked from `PUBLIC`. A before/after comparison of the whole chain showed no change for `authenticated` or `service_role` on any existing function or table.
- **Guard for the future.** `infra/test/migration-runner/ledger-checks.mjs` (CI) fails when `anon` can execute any `fulbo_parejo` function other than `get_public_match`, or holds any table privilege, with a negative control. New functions must keep revoking `PUBLIC`/`anon`, as every migration here already does.
- Backups: `public_matches` is admitted by `infra/railway/archive_contract.py` (`PUBLIC_MATCH_TABLES`, timeline generation, with data and RLS).

## Files

| Area | Files |
|---|---|
| Database | `supabase/migrations/20261212130000_public_matches.sql`, `supabase/migrations/20261212160000_public_match_favourite.sql`, `supabase/tests/public_matches.sql`, `supabase/tests/public_match_favourite.sql` |
| Domain | `src/domain/publicMatch.ts` (snapshot, reading, copy, header) |
| Client | `src/lib/publicMatchApi.ts` (RPCs, decoder, demo storage), `src/lib/publicMatchRoute.ts`, `src/lib/publicMatchOg.ts`, `src/lib/matchShare.ts` |
| UI | `src/views/PublicMatchPage.tsx`, `src/views/PublicMatchShare.tsx`, `src/views/publicMatch.css`, `src/App.tsx` (pitch panel, image header), `src/main.tsx` |
| Infra | `vite.config.ts` (`partido.html`), `infra/railway/Caddyfile.web`, `infra/railway/archive_contract.py`, `infra/railway/test_restore.py`, `infra/test/migration-runner/ledger-checks.mjs` |

## Verification

- `supabase/tests/public_matches.sql` on disposable `postgres:17-alpine` with the full chain (bootstrap `infra/test/roster-roles/bootstrap.sql`): RED without the migration (`create_public_match` missing), GREEN with it. Covers owner and technical creation, player and outsider denial, direct table denial for owner and anon, anon read of the exact projection with no roster/account/rating data, malformed tokens, 18 invalid inputs (smuggled `rating`/`id`, extra keys, enums, colours, names, partnerships, venue and date limits), revocation, expiry, roster cascade, rate limit and the anon surface.
- Favourite (2026-12-12): `supabase/tests/public_match_favourite.sql` on disposable `postgres:17-alpine`, migrations wrapped as `infra/test/roster-roles/checks.mjs` does. RED before `20261212160000_public_match_favourite.sql` (a reading with `favourite` rejected), GREEN after; `public_matches.sql` and `definer_search_path.sql` still pass. A mutation accepting an extra edge makes it fail. Browser (demo): unbalanced teams → panel "Equipo Oscuro llega como favorito por 1.71 goles", share text ends with the 🔥 line before the link, `/partido/<token>` shows the hype and no decimal number or "media" anywhere on the page. The client retries a failed creation once without the favourite, for a database that predates the migration.
- Privilege differential: whole chain before vs after the migration; only the new functions and table differ.
- `infra/railway` unittests (backup/restore, 30 tests) in Docker; Caddyfile validated with `caddy:2.10.2-alpine`.
- Vitest: 273 tests pass; `npm run build` passes and emits `dist/partido.html`.
- Orca browser, demo mode, desktop 1280 and mobile 390, light and dark: organiser fields and link, public page, unavailable page, revoked link, shared image header. Keyboard: Cancha → Día → Hora → Crear link; public page Tab order brand → header CTA → close CTA with visible focus.

## Limitations

- No per-match OG title (see Open Graph above).
- A link is a snapshot: after changes the organiser must create a new one; the old one stays live until it expires or is revoked.
- Revocation needs the token, which the organiser has only in the session that created it. There is no list of past links yet.
- Demo mode keeps links in the browser that created them, so they open only there.
- The shared image (organiser's own) keeps its previous content, including the balance gap; only the public page is rating-free.
- The favourite needs the migration deployed: until then, creating a link with a favourite fails and the share falls back to the image only (with a toast).
- `vercel.json` (legacy host) has no `/partido` rewrite; production is Railway/Caddy.
