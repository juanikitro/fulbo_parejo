Objective: verify the daily backup recovery (#7) and prepare the remaining Railway activation work (#8) as an approval-gated runbook.
Branch: `codex/railway-backup-migrations-gate` from `origin/main` (40c4057). Delivery: local commits only, no push/PR. Runners: Python `unittest` and Node harnesses inside Docker (`desktop-linux`).

## Specs

- S1 (#7): "Backup diario fallando: `pg_dump` falló 3–4 y 8–10 de diciembre según `docs/railway-stability.md`." The user believes "creo que ya esta arreglado": verify from Railway read-only evidence, do not assume. If still failing, fix with a local Docker reproduction, no prod access.
- S2 (#8): "Activar el gate de migraciones en Railway (servicio `migrations` privado + Web esperando la huella), alertas 5xx y prueba de restauración — está documentado pero no ejecutado." Prepare repo-side and local work so activation is a short, exact, approval-gated runbook. No Railway mutation, no real database access.
- S3: Verify `railway.migrations.json`, `railway.web.json`, the migrator Dockerfile and `wait-for-migrations.sh` build and pass their local tests (`test_migrations_ready.py`, ledger tests) in Docker.
- S4: Propose alert definitions (5xx / route health / backup age) in an applicable form, documenting the Railway mechanism; read/propose only, create no monitors.
- S5: Local restore drill that restores the latest-format backup into an isolated local Postgres from a fixture dump (not prod data) and checks schema/rows.
- S6: Update `docs/railway-stability.md` with verified #7 status and #8 runbook (what changed, why, verification, limitations).

## Tasks

| ID | Specs | Route | Status | Evidence |
|---|---|---|---|---|
| T1 | S1 | inline (read-only Railway) | done | see L2 |
| T2 | S1, S4 | inline (trivial) | done | 73e6e39; RED KeyError 'message' -> GREEN 18 tests |
| T3 | S4 | inline (trivial) | done | c1ad662; RED reproduced prod traceback -> GREEN 5 tests |
| T4 | S5 | delegated writer (sonnet) | pending | restore drill harness |
| T5 | S3 | inline checks | done | 81302de (.gitattributes); see L4 |
| T6 | S4, S6 | inline docs | pending | runbook + alerts |

## Log

- L1 (2026-12-11, user, verbatim): "orquesta en paralelo el plan y desarrolllo de 1, 5, 6, 7 (creo que ya esta arreglado) 8"
- L2 (2026-12-11, read-only Railway evidence, project `fulboparejo` e928083d, env production): backup deployment `498524e9` (commit 520eb89, no wait phase) failed at 2026-12-10T06:02:58Z `pg_dump failed with exit code 1`. Deployment `ecfcdb28` (commit deff601, contains fix 5379a68 #87) ran 2026-12-11T06:02:45Z: `BACKUP_DATABASE_WAIT` → `BACKUP_DATABASE_EXPORT` (+0.95 s) → upload → roundtrip event (blank message, matched by `@event:ENCRYPTED_BACKUP_ROUNDTRIP_OK`) → three `BACKUP_RETENTION` lines, which only run after a verified roundtrip. Only one post-fix run exists so far. Plain-text search for `ROUNDTRIP` returns nothing: the documented alert recipe cannot work as written (T2).
- L3: #8 discovery: the `migrations` service (2cd144df) already exists, deployment `dff52e7c` SUCCESS (1a757d3), sleep enabled, healthcheck `/healthz`; Web (d4547a5e) start command is `sh /opt/fulbo/wait-for-migrations.sh`, deployment `e75acf06` (40c4057) logged `Migration release verified` at 2026-12-11T14:24:00Z. The gate is already active; remaining #8 work is alerts and the restore drill. The migrator logs a `KeyboardInterrupt` traceback on every sleep stop (T3).
- L4: S3 checks on a clean `git archive` of 81302de: both images build, `caddy validate` OK, fingerprint match `25fff81e...6023`, ledger-checks 4/4 PASS, `test_migrate` 6 OK, `test_migrations_ready` 5 OK, backup/restore unit tests 18 OK. Effective Railway settings (GraphQL read) equal both JSON files. Found CRLF `wait-for-migrations.sh` on Windows checkouts -> `.gitattributes` `*.sh eol=lf`.
- L5: Railway native monitors cover CPU/RAM/disk/egress only (Pro); webhooks cover deployment Failed/Crashed. No Sentry project for Fulbo. Runbook with approval-gated steps written in `docs/railway-stability.md`.
