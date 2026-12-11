Objective: publish Fulbo Parejo on Google Play as a Trusted Web Activity (TWA) that wraps the production PWA at `https://fulboparejo.juanikitro.com`.
Branch: `codex/play-store-twa` from `origin/main` (`3973f49`). Delivery: ask-on-risk; local work-unit commits only (push/PR are the user's decision).
Runner: Vitest (`npm test`), `npm run build`, SQL tests on disposable `postgres:17-alpine` with the full migration chain, Android build in Docker.

## Specs

- S1 Account deletion (Play requirement), decided 2026-12-11: "Transferir o borrar". If a roster the user owns has another technical member, ownership passes automatically to the oldest technical member and the roster is kept. If nobody else manages it, it is deleted. Before confirming, the user sees what will happen to each roster.
- S2 Deletion is available in the app and on the web (same PWA). A public page `/borrar-cuenta` explains how to delete the account and data, because Play asks for a web URL.
- S3 Public privacy policy page `/privacidad`, contact `hola@mayofy.dev`.
- S4 PWA ready for Play: maskable icon in the manifest; `/.well-known/assetlinks.json` served by Caddy with the certificate fingerprint replaceable in one place.
- S5 Android TWA project, package `com.juanikitro.fulboparejo`, generated with Bubblewrap, versioned in `android/`, built in Docker. The keystore is never committed.
- S6 Guide `docs/play-store.md` with the steps only the user can do: Play account, keystore, App Signing fingerprint, closed testing with testers, store listing.

## Tasks

- T1 · S1 S2(in-app) · inline (high risk: item 1 deletes stored data, item 2 security definer over `auth.users`) · migration + `supabase/tests/account_deletion.sql` + `account_deletion_edges.sql` + account dialog · status: done (RED: preview function missing; GREEN: all SQL suites on postgres:17, Vitest, build; independent verifier: S1/S2 PASS, no blockers) · commits 0bb9149, 384d8db
- T2 · S2(page) S3 S4 · delegated writer (parallel unit, disjoint surface) · status: done (Vitest, build, Caddy 2.10.2 probe: assetlinks 200 application/json, missing .well-known 404, legal routes 200) · commit cf441a0
- T3 · S5 S6 · delegated writer (parallel unit, disjoint surface) · status: done (Docker build with throwaway key: signed .aab 2.3 MB and .apk; regenerate checksum matches; Play fee and 12-tester/14-day rule checked on Play Console Help 2026-12-11) · commit: see git log (feat(play): add the Android TWA project)
- T4 · S5 (publication) · owner · status: blocked on Play Console (see L9)

## Log

- L1 (2026-12-11, user): "planifica bien como convertirla en TWA y luego orquesta el desarrollo hasta finalizarla. usa /grilling si necesitas"
- L2 (2026-12-11, grilling): shared rosters on deletion → "Transferir o borrar (Recommended)"; package → `com.juanikitro.fulboparejo`; contact email → `hola@mayofy.dev`; plan summary confirmed ("Sí, avanzá").
- L3 Evidence: in pinned `supabase/postgres:17.6.1.136`, role `postgres` has DELETE on `auth.users` (owner `supabase_auth_admin`). The migrator runs as `PGUSER=postgres` (`docs/railway-stability.md:65`), so a security definer function created by migrations can delete the caller's auth user.
- L4 Evidence: a roster with matches cannot be deleted directly (`match_participants.player_id` is `on delete restrict`); deletion removes matches first. Another session edits callup/README in the same worktree: commits stage only this feature's hunks.
- L5 Browser (Orca, demo mode): legal pages desktop/390 px; account dialog by keyboard (focus to close, Tab to Borrar cuenta, Enter, focus to input, Escape closes and returns focus to Cuenta); backdrop click keeps typed confirmation. Preview with real rosters not reachable in demo mode (covered by SQL + unit tests).
- L6 Not verified: Google OAuth inside the TWA on a real device; Play App Signing fingerprint flow (owner steps). Production migration deploy and Play Console steps are the owner's (docs/play-store.md).
- L7 (2026-12-11, user): "hace push, pr, revisa que no haya conflictos con las otras implementaciones que se hacen en paralelo y si no mergea. ya tengo la cuenta de play asi que ya podriamos desplegar la app en la publica". PR #98 merged after the user chose "Mergear ahora" (remaining adjacent-line conflicts with `public-match-page` and `try-without-login` documented on the PR). Production: migrations and web SUCCESS on 72f638c; PostgREST loads 30 RPCs.
- L8 PR #99: `infra/android/assetlinks.mjs` fingerprint writer; Android project regenerated from the deployed manifest. PR #100: upload key SHA-256 `0A:98:A5:64:ED:B5:FD:7D:EF:73:15:08:9B:73:CB:DD:DB:6E:07:EE:E6:3C:7E:CE:96:A0:65:83:D4:0B:EF:7C` in `assetlinks.json`; Google `assetlinks:check` returns `"linked": true`. Upload keystore and signed release `.aab`/`.apk` live outside the repo in `%USERPROFILE%\.fulboparejo-play\` (ACL restricted to the user).
- L9 Remaining, owner-only (Play Console, no agent access): create the app with Play App Signing, upload the `.aab` to internal testing, send the App signing key SHA-256 so it is added with `node infra/android/assetlinks.mjs <app-signing> <upload>`, closed testing (12 testers x 14 days if the account is personal and created after 2023-11-13), store listing and Data safety.
