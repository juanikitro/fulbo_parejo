# Verify the Railway migration ledger without using Railway

The PostgreSQL 17 fixture independently replays the 25 historical migrations, then exercises the migration runner as an operator would. It starts its own database and tool containers without published ports and removes only those containers afterwards.

## Run

1. Build the migration service image locally from `infra/railway/Dockerfile.migrations`.
2. Run `node infra/test/migration-runner/ledger-checks.mjs <local-image-tag-or-ID>` from the repository root. The database image `postgres:17-alpine` must already be present in the active local Docker context.
3. Run `python -B -m unittest discover -s infra/railway -p test_migrate.py` for the CLI-only checks. No database connection is needed.

The harness applies every pinned file using ordinary `psql` before trying adoption. It substitutes only the historical admin seed identity with existing fixture data. Subsequent migrations, intentional drift, locking and failures are synthetic and isolated.

## What passes

| Check | Expected evidence |
| --- | --- |
| Baseline gate | Missing ledger stops apply and verify. Empty DB, altered RLS and incompatible private grants stop adoption without creating the ledger. Explicit adoption seeds exactly 25 rows; repeated adoption is rejected. |
| Transaction | A later broken migration, transaction-control statement or psql command causes the entire pending group to roll back, including already executed SQL and ledger inserts. |
| Pending migrations | Baseline checks run on a copy holding only the 25 pinned files. Repository migrations added after the baseline then apply on top of the adopted ledger, leave the baseline rows untouched, verify, and drive readiness with the image's full fingerprint. |
| Lock | Only one concurrent invocation runs migrations; a waiter observes the committed ledger and skips the work. |
| Exact version | Out-of-date images, modified migration contents and modified ledger hashes stop rollout. The exact image verifies with a read-only fixture role. |
| History | The checksum is derived from ordered `version filename SHA-256\n` entries. SQL content is UTF-8 with CRLF normalized to LF; filename, content and order are otherwise significant. |

## Boundaries

The catalog digest checks columns, constraints, routines, triggers, RLS policies, indexes and sequences in `fulbo_parejo` and `match_proposal_private` against the independently replayed PostgreSQL 17 history. It is sensitive to catalog drift and server deparser differences. It does not prove production execution, row data, historical grants, or prior backup recovery. Adoption also checks representative effective API and private-schema grants; the operator must still validate provenance in the intended environment.

Pending migrations must be executable as transactional SQL. Do not include explicit transaction commands, psql commands, `CREATE INDEX CONCURRENTLY`, or external side effects. New backups include the ledger, but the current logical restore namespace selection does not restore it. A restore without the ledger fails closed and requires separately reconciled provenance. The local harness does not test Railway identities, deploy hooks, or permissions in production.
