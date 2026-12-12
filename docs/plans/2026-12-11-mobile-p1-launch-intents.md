# Mobile P1: launch intents (shortcuts, share target, contact picker)

Backlog items 13, 14 and 15 of `docs/mobile-first.md` (spec S7).

## What

1. **App shortcuts.** Long-pressing the installed icon offers "Nuevo partido", "Cargar resultado" and "Plantel". They open `/?tab=match`, `/?tab=match&action=result` and `/?tab=squad`.
2. **Web Share Target.** The app is offered in the system share sheet. Sharing a WhatsApp list opens the app on the match tab with the "Pegar lista de WhatsApp" review (`views/WhatsAppListImport.tsx`, from main) already filled with the shared text, so the organizer confirms matches and can create unknown players there. A blank share shows "No encontré texto en lo que compartiste."
3. **Contact Picker (button removed on 12 December 2026).** The "Desde contactos" button pushed "Reajustar medias" out of its column on phones, so Plantel no longer shows it. The queue code (`src/lib/contactQueue.ts`, the queue in the player editor) is still there, but nothing starts it. Original behaviour: in Plantel, "Desde contactos" (only where `navigator.contacts` and `ContactsManager` exist) picks several contacts. The player form opens once per name, prefilled, with a "1 de 3" indicator and a "Terminar" button.

## How

- `src/lib/startupIntent.ts` (pure): `parseStartupIntent(search)` reads `tab`, `action=result`, `share_title`, `share_text`, `share_url`; unknown values are ignored. `stripStartupParams` removes only those keys, so `invite` and the auth callback params survive. `resolveStartupIntent` turns an intent plus context (role can manage, recordable match, active players) into a plan: tab, players to select, toast.
- Shared text is not parsed here: `resolveStartupIntent` returns `importText`, and `App.tsx` opens the existing list review with `initialText`, which parses it with `domain/whatsappList.ts`. An earlier separate parser (`sharedList.ts`) was removed when main gained that review, to keep one parser.
- `src/App.tsx`: the intent is read once at mount and the params are removed with `history.replaceState(history.state, ...)`, so the back-stack entries are kept. The intent is applied once, after the roster and role have loaded (`startupPending` ref). Squad and history tabs and the share flow need a role that can manage the roster; other roles only get the match tab. Selection uses the existing `selected` state.
- `src/lib/contactQueue.ts` (pure): queue creation (trim, dedupe), advance, progress and feature detection. `App.tsx` opens the existing `PlayerEditor` for the current name; saving or closing advances the queue, "Terminar" ends it.
- `public/manifest.webmanifest` gets `shortcuts` and `share_target` (GET, params `share_title`, `share_text`, `share_url`). `android/twa-manifest.json` gets the same `shortcuts` (absolute URLs) and `shareTarget`.

Existing manifest fields and icons did not change. Shortcut icons reuse the app icon scaled to 96 px (`public/shortcut-96.png`).

## Verification

- Vitest: `startupIntent`, `contactQueue`, manifest (shortcuts and share target exist, same-origin URLs, icons on disk) and the Squad view (button hidden without the picker). Written test-first.
- `npx vitest run` and `npm run build` pass.
- Not verified here: a real Android install (shortcuts and share sheet need the rebuilt TWA), and the Contact Picker (Android Chrome only, secure context).

## Limits

- **TWA rebuild needed.** Shortcuts and the share target in the installed Play app come from the generated Android project. They appear only after `regenerate`, a version bump and a new upload. The web (PWA) manifest takes effect on deploy.
- `action=result` opens no result sheet: a result needs the winner, and the match proposal lives in memory only, so right after launch there is normally no match. The user gets "Todavía no hay un partido armado para cargar el resultado." or, with a match, a hint to tap who won.
- The share flow and the tab params are dropped if the user must log in first and the OAuth redirect loses the query.
- Matching is heuristic. Header lines that do not end in ":" are listed as unmatched names.
- Contacts without a name are skipped; picked names are not sent anywhere.
