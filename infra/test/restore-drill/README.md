# Local restore drill

Proves that the current backup archive format restores into an empty PostgreSQL and matches the source, using only synthetic data and no Railway or production access.

## What runs

1. Builds the production images from `infra/railway/Dockerfile.postgres` (Supabase PostgreSQL 17 plus service roles) and `infra/railway/Dockerfile.backup`.
2. Starts a source and a destination database on two separate internal Docker networks. Each has the alias `postgres.railway.internal`, so `backup.py` and `restore.py` take their Railway code paths.
3. Applies every file in `supabase/migrations/` to the source, in order, then `seed.sql`. The seed fills the application tables, a rating timeline event and both Elo snapshot tables.
4. Runs `backup.py` unchanged with `BACKUP_PHASE=scheduled`. Only `boto3.client` is replaced, by the filesystem store in `fake-s3.py` on a Docker volume.
5. Runs `restore.py` unchanged against the empty destination with the stored object key and SHA-256. It then compares per-table row counts, the rating sequence state and the column inventory of `auth`, `fulbo_parejo` and `match_proposal_private` with the source.
6. Runs a second restore into the now non-empty destination, which must refuse before writing.

Passwords and the encryption key are random per run. They reach containers through the Docker client environment (`-e NAME`), never through arguments or output.

## Run

From the repository root, with Node 24 and Docker on the `desktop-linux` context. The first run pulls `supabase/postgres:17.6.1.136`.

```powershell
node infra/test/restore-drill/drill.mjs
```

Expected end of output:

```text
PASS: restore matched (17 tables, 31 rows, timeline verified); counts and columns equal source
PASS: restore into a non-empty destination refused without changes
drill: cleanup verified, nothing labelled fulbo-drill-<id> remains
```

The runner removes the containers, networks, volume and images labelled `fulbo.restore-drill=<owner>`, then checks that none remain. It keeps the pulled base image.

## Boundaries

- Restore runs as `supabase_admin`: it drops and recreates the `auth` schema, which the image's `postgres` role cannot do. A production restore needs an equally privileged credential.
- The data and Auth users are synthetic, and only one archive generation (the current migrations) is exercised. The drill does not touch the real bucket, encryption key, or the production archive. It does not restore the `fulbo_release` ledger (see `docs/railway-stability.md`).
- Restoring the latest production backup is a separate, approved operation.
