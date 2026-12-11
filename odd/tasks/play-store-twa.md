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

- T1 · S1 S2(in-app) · inline (high risk: item 1 deletes stored data, item 2 security definer over `auth.users`) · migration + `supabase/tests/account_deletion.sql` + account dialog in the app · status: in progress
- T2 · S2(page) S3 S4 · delegated writer (parallel unit, disjoint surface) · status: pending
- T3 · S5 S6 · delegated writer (parallel unit, disjoint surface) · status: pending

## Log

- L1 (2026-12-11, user): "planifica bien como convertirla en TWA y luego orquesta el desarrollo hasta finalizarla. usa /grilling si necesitas"
- L2 (2026-12-11, grilling): shared rosters on deletion → "Transferir o borrar (Recommended)"; package → `com.juanikitro.fulboparejo`; contact email → `hola@mayofy.dev`; plan summary confirmed ("Sí, avanzá").
- L3 Evidence: in pinned `supabase/postgres:17.6.1.136`, role `postgres` has DELETE on `auth.users` (owner `supabase_auth_admin`). The migrator runs as `PGUSER=postgres` (`docs/railway-stability.md:65`), so a security definer function created by migrations can delete the caller's auth user.
