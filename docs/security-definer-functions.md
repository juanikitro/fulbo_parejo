# Security definer functions

Every `SECURITY DEFINER` function in `fulbo_parejo` and `match_proposal_private` must list `pg_temp` **last** in its `search_path`.

```sql
create function fulbo_parejo.example()
returns void
language plpgsql security definer set search_path = fulbo_parejo, pg_temp as $$ ... $$;
```

## Why

When `pg_temp` is not listed, PostgreSQL searches the caller's temporary schema **first** for tables. A session that can run arbitrary SQL could create a temporary table called `players` and make a definer function read it instead of the real table, for example to pass an authorization check on another roster's player.

The API (PostgREST) cannot create temporary tables, so this was not reachable from the app. It is defence in depth for any future direct SQL access.

## What changed

- `20261212000000_definer_search_path_pg_temp.sql` appends `pg_temp` to the existing `search_path` of every definer function. It keeps each function's current path, so resolution of the function's own objects does not change, and it is idempotent. An empty path becomes `pg_temp`.
- `supabase/tests/definer_search_path.sql` fails if any definer function lacks `pg_temp` last, and reproduces the shadowing attack against `reset_player_learning`.

## Verification

- RED on the pre-fix chain: the shadow probe raised `SHADOWED: reset_player_learning trusted a temporary players table`.
- GREEN on the full chain (disposable `postgres:17-alpine`): the new suite plus `account_deletion`, `account_deletion_edges`, `bayesian_ratings`, `guest_match_results`, `incremental_rating_replay`, `rating_timeline`, `roster_lifecycle` and `match_history_substitutions` (with seed) all pass.

## Limitation

New functions must declare `pg_temp` themselves. The SQL suite catches the omission, but only when it runs.
