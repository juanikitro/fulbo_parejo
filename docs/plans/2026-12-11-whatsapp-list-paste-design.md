# Build the call-up from a pasted WhatsApp list

WhatsApp groups organise each match with a numbered list ("1. Juan, 2. Pedro…"). Managers (Propietario and Cuerpo técnico) can now paste that message into **Nuevo partido** and the app builds the call-up: it recognises the players already in the roster, asks about names that only look similar, and creates the ones that do not exist yet. The default chip selection is unchanged; the paste flow is an extra button.

## Quick path

1. In **1 · Convocatoria**, tap **📋 Pegar lista de WhatsApp** (under the counter).
2. Paste the message and tap **Leer lista →**. Nothing is saved yet.
3. Review each line. Exact matches are already chosen. Lines marked **¿Quién es?** need a decision: one of the proposed players, **Es otro: crear**, **Invitado** or **Ignorar**. New names default to **Crear jugador** with an editable name, an optional rating and position.
4. Set the shared **Media inicial de los nuevos** if needed and tap **Convocar N ✓**. New players are created, guests added, and the call-up is replaced by the list.

## Parsing (`src/domain/whatsappList.ts`)

| Input | Result |
|-------|--------|
| `1. Juan`, `1- Juan`, `1) Juan`, `1: Juan`, `1 Juan`, `7️⃣ Juan`, `- Juan`, `• Juan`, `* Juan` | Entry "Juan". |
| `7.`, `8)` (empty slot) | Skipped (`empty-slot`). |
| Unnumbered lines when the list has numbers or bullets (`*Lista jueves 21hs*`, `Cancha 3 - Palermo`) | Skipped (`header`). A paste without any numbering treats each line as a name, except lines with digits, ending in `:` or with header words (lista, partido, jueves, hs…). |
| `Juan ✅`, `@Juan`, `*Juan*`, `_Juan_`, emojis | Cleaned to "Juan". |
| `Juan (arquero)`, `Juan - llega 21:15`, `Juan, de arquero` | Name "Juan", note shown next to it. A note that mentions arquero/arco/portero/golero pre-selects position PO for a new player. |
| `Juan P.` | "Juan P." (the initial's dot is kept). |
| `Juan +1`, `Juan + 2` | "Juan" plus "Invitado de Juan" (and "Invitado 2 de Juan"), defaulting to match guest. |
| `Pedro ❌`, `~Pedro~`, names after `Bajas` / `No van` | Section `out`: shown, default **Ignorar**. |
| Names after `Suplentes`, `Reservas`, `Banco`, `Lista de espera` | Section `reserve`: shown with the **Suplente** badge, default **Ignorar** (decision A1: the list's main block is who plays; a manager can switch any reserve on). |
| Same name twice, ignoring case and accents | Later lines marked **Repetido**, default **Ignorar**. |
| `josé maría`, `NICOLÁS` | Tidied to "José María", "Nicolás". Mixed-case names are kept as typed. |
| No letters (`@5491122334455`) or over 60 characters | Skipped (`unreadable`), never turned into a player. |

## Matching (`src/domain/callupListReview.ts`)

Names are compared normalised: lower case, no accents, punctuation as spaces. Only **active** players are candidates.

- **Exact** — the normalised name (also with spaces removed: "JuanPerez") equals exactly one player. Chosen automatically.
- **Homonyms** — two players with the same normalised name are never chosen automatically: both are offered (`mismo nombre`).
- **Similar** — scored, best first, at most 4 candidates, never applied without a click:
  - `coincide la inicial` (0.95): "Juan P." ↔ "Juan Pérez"; "J. Pérez" ↔ "Juan Pérez".
  - `mismo nombre de pila` (0.85): "Juan Pérez" ↔ "Juan".
  - `apodo conocido` (0.8): a curated list of rioplatense nicknames (Nacho↔Ignacio, Pancho↔Francisco, Juani↔Juan, Nico↔Nicolás…).
  - `nombre parecido` (0.8): one name starts the other (Nico↔Nicolás, Fede↔Federico), or a shared prefix of 4+ letters with at most 2 letters left (Juancito↔Juani).
  - `escritura parecida` (0.65–0.7): edit distance with transpositions ≤ 1 (≤ 2 for 7+ letters): "Fedee", "Lucsa".
  - Two-word names with clearly different surnames ("Juan G." vs "Juan Pérez") are not proposed. Names shorter than 3 letters never match by prefix.
- **Unknown** — nothing close: default **Crear jugador**.

## Review rules

`summarizeReview` counts *en el plantel / a confirmar / nuevos / invitados / ignorados* and blocks **Convocar** while there is:

- a line still pending (`¿Quién es?`);
- the same player chosen for two lines;
- a new player with an empty name, a name an active player already has (choose that player instead), or a name repeated among the new ones;
- a rating override outside the roster scale.

## Creating players (`src/lib/callupListCreate.ts`)

Each new player goes through the existing `createPlayer` (Supabase or demo repository), so no migration or new RPC exists. The starting point is the player editor's **Número** mode (`priorFromNumber` in `src/domain/initialRating.ts`): base = learned = Elo seed = prior mean, `priorSd = ratingSd` by confidence. The shared rating defaults to the roster's mean learned rating and confidence to **Poco seguro**, because a name in a list says nothing about the level. A row can override the number and set a position. Icon and colour rotate through the catalog. Fine tuning (Comparar, Votos, secondary position, icon) stays in the regular editor in **Plantel**.

Players are created one by one. If one fails, the ones already created stay in the roster and their rows become regular matches; the failed rows show the error and the dialog stays open, so **Convocar** again only creates what is missing.

## Applying

The call-up is **replaced** by the list (decision A3). Players with a fixed team ("Fijar jugadores") stay selected. Guests not on the list are unmarked, not removed. When the call-up was empty the replace checkbox is hidden. Team-size rules are unchanged: matchmaking still needs at least two people and handles an odd count with the No asignado rule. No proposal survives a change of the call-up.

## Verification

- `src/domain/whatsappList.test.ts` (14), `src/domain/callupListReview.test.ts` (18), `src/lib/callupListCreate.test.ts` (4), `src/views/WhatsAppListImport.test.tsx` (4, static markup).
- Full suite `npm run test` and `npm run build` (native Node 24; Docker Desktop could not mount this worktree path).
- Browser (Orca, demo mode, desktop 1440 and mobile 390, dark and light): pasted a 19-line list with header, empty slots, ✅, (arquero), +1, a repeat and Suplentes; confirmed 4 similar names, turned "Juan P." into a new goalkeeper "Juan Pablo", applied: 9 roster + 1 guest selected, 3 players created with the expected prior (σ = 1.5 on the 10 scale), teams built. Keyboard: focus starts in the text area, Tab stays inside the dialog, Escape closes and returns focus to the button.

## Limitations

- Archived players are never proposed; pasting an archived player's name proposes creating a new one.
- The nickname list is curated and finite; unknown nicknames still fall back to prefix/typo rules or to **Crear**.
- Partial-failure handling in the dialog is covered by the helper's unit test, not by a DOM test (the repo has no jsdom).
- Chat exports with timestamps (`[21:03, 11/12] Juan: …`) are not stripped; paste the list message itself.
