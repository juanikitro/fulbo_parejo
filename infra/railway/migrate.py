"""Guard Railway releases with a pinned, transactional PostgreSQL ledger."""

import argparse
from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import parse_qsl, unquote, urlsplit


HERE = Path(__file__).resolve().parent
NAME = re.compile(r"([0-9]{14})_[A-Za-z0-9_-]+\.sql\Z")
DIGEST = re.compile(r"[0-9a-f]{64}\Z")


class MigrationError(Exception):
    pass


@dataclass(frozen=True)
class Migration:
    version: str
    name: str
    digest: str
    sql: bytes

    @property
    def entry(self):
        return (self.version, self.name, self.digest)


def load_migrations(directory):
    migrations = []
    for path in sorted(directory.iterdir()):
        if not path.name.lower().endswith(".sql"):
            continue
        match = NAME.fullmatch(path.name)
        if not match or not path.is_file() or path.is_symlink():
            raise MigrationError("invalid migration filename or file type")
        version = match[1]
        if migrations and version == migrations[-1].version:
            raise MigrationError(f"duplicate migration version {version}")
        # Match immutable Git blobs on both LF and Windows CRLF checkouts.
        sql = path.read_bytes().replace(b"\r\n", b"\n")
        if not sql.strip() or b"\0" in sql or b"\r" in sql or sql.startswith(b"\xef\xbb\xbf"):
            raise MigrationError(f"migration {version} must contain UTF-8 SQL without a BOM")
        sql.decode("utf-8")
        migrations.append(Migration(version, path.name, sha256(sql).hexdigest(), sql))
    if not migrations:
        raise MigrationError("no migrations found")
    return migrations


def fingerprint(entries):
    return sha256("".join(" ".join(row) + "\n" for row in entries).encode("ascii")).hexdigest()


def load_baseline(path):
    try:
        baseline = json.loads(path.read_text(encoding="utf-8"))
        rows = [tuple(row) for row in baseline["entries"]]
        versions = []
        for version, name, digest in rows:
            match = NAME.fullmatch(name)
            if not match or match[1] != version or not DIGEST.fullmatch(digest):
                raise ValueError
            versions.append(version)
        if (
            not rows or versions != sorted(set(versions))
            or fingerprint(rows) != baseline["manifest_sha256"]
            or not DIGEST.fullmatch(baseline["catalog_sha256"])
        ):
            raise ValueError
    except (OSError, ValueError, TypeError, KeyError):
        raise MigrationError("invalid pinned migration baseline") from None
    return baseline, rows


# The app-specific catalog proof omits owners, per-install service-role settings,
# and row data. Effective API/private privileges are checked separately.
CATALOG = """
with namespaces as (
    select oid, nspname from pg_namespace
    where nspname in ('fulbo_parejo', 'match_proposal_private')
), relations as (
    select c.*, n.nspname from pg_class c join namespaces n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
), objects(item) as (
    select jsonb_build_array('schema', nspname) from namespaces
    union all
    select jsonb_build_array('relation', nspname, relname, relkind,
        relrowsecurity, relforcerowsecurity,
        case when relkind in ('v', 'm') then pg_get_viewdef(oid) end)
    from relations
    union all
    select jsonb_build_array('column', r.nspname, r.relname, a.attname,
        format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity,
        a.attgenerated, pg_get_expr(d.adbin, d.adrelid))
    from relations r join pg_attribute a on a.attrelid = r.oid
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where a.attnum > 0 and not a.attisdropped and r.relkind <> 'S'
    union all
    select jsonb_build_array('constraint', r.nspname, r.relname, c.conname,
        c.convalidated, pg_get_constraintdef(c.oid))
    from relations r join pg_constraint c on c.conrelid = r.oid
    union all
    select jsonb_build_array('index', r.nspname, r.relname, i.indisvalid,
        pg_get_indexdef(i.indexrelid))
    from relations r join pg_index i on i.indrelid = r.oid
    union all
    select jsonb_build_array('policy', r.nspname, r.relname, p.polname, p.polcmd,
        p.polpermissive, array(
            select case when x.role = 0 then 'PUBLIC' else s.rolname::text end
            from unnest(p.polroles) x(role) left join pg_roles s on s.oid = x.role
            order by (case when x.role = 0 then 'PUBLIC' else s.rolname::text end) collate "C"
        ), pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid))
    from relations r join pg_policy p on p.polrelid = r.oid
    union all
    select jsonb_build_array('trigger', r.nspname, r.relname, t.tgenabled,
        pg_get_triggerdef(t.oid))
    from relations r join pg_trigger t on t.tgrelid = r.oid where not t.tgisinternal
    union all
    select jsonb_build_array('routine', n.nspname,
        replace(pg_get_functiondef(p.oid), E'\\r\\n', E'\\n'))
    from namespaces n join pg_proc p on p.pronamespace = n.oid
    where p.prokind in ('f', 'p') and not exists (
        select 1 from pg_depend d where d.classid = 'pg_proc'::regclass
        and d.objid = p.oid and d.deptype = 'e'
    )
    union all
    select jsonb_build_array('sequence', r.nspname, r.relname, s.seqtypid::regtype::text,
        s.seqstart, s.seqincrement, s.seqmax, s.seqmin, s.seqcache, s.seqcycle)
    from relations r join pg_sequence s on s.seqrelid = r.oid
)
select encode(sha256(convert_to(
    string_agg(item::text, E'\\n' order by item::text collate "C"), 'UTF8'
)), 'hex') from objects
"""

BASELINE_GRANTS = """
    if not has_schema_privilege('authenticated', 'fulbo_parejo', 'USAGE')
       or not has_function_privilege('authenticated',
            'fulbo_parejo.replace_match_history_players_with_performance(uuid,text,integer,jsonb,jsonb)', 'EXECUTE')
       or has_function_privilege('anon',
            'fulbo_parejo.replace_match_history_players_with_performance(uuid,text,integer,jsonb,jsonb)', 'EXECUTE')
       or not has_schema_privilege('fulbo_match_proposal', 'match_proposal_private', 'USAGE')
       or has_schema_privilege('fulbo_match_proposal', 'match_proposal_private', 'CREATE')
       or not has_function_privilege('fulbo_match_proposal',
            'match_proposal_private.proposal_inputs(uuid,uuid,uuid[])', 'EXECUTE')
       or has_function_privilege('fulbo_match_proposal',
            'match_proposal_private.roster_role(uuid,uuid)', 'EXECUTE')
       or exists (
           select from unnest(array['anon', 'authenticated', 'service_role']) as actor
           where has_schema_privilege(actor, 'match_proposal_private', 'USAGE,CREATE')
             or has_function_privilege(actor,
                   'match_proposal_private.proposal_inputs(uuid,uuid,uuid[])', 'EXECUTE')
             or has_function_privilege(actor,
                   'match_proposal_private.roster_role(uuid,uuid)', 'EXECUTE')
       )
       or exists (
           select from pg_roles where rolname = 'fulbo_match_proposal'
             and (rolsuper or rolinherit or rolcreaterole or rolcreatedb or rolbypassrls)
       )
    then
        raise exception 'fulbo: baseline API or private privileges do not match';
    end if;
"""

BEGIN = "begin isolation level read committed;"
WRITE_TIMEOUTS = "set local lock_timeout = '30s'; set local statement_timeout = '120s';"
# Shared by apply and adopt. Acquire in a separate statement so a waiting
# updater obtains a fresh READ COMMITTED snapshot after the preceding commit.
LOCK = "select pg_catalog.pg_advisory_xact_lock(22002663, 7832412);"
LEDGER = "fulbo_release.migrations"


def manifest_values(rows):
    return ",\n".join(
        f"({position}, '{version}', '{name}', '{digest}')"
        for position, (version, name, digest) in enumerate(rows, 1)
    )


def ledger_checks(rows, baseline_length, full=False):
    count_check = f"or applied_count <> {len(rows)}" if full else ""
    return f"""
    if to_regclass('{LEDGER}') is null then
        raise exception 'fulbo: migration ledger missing; explicit adoption required';
    end if;
    if not exists (
        select from pg_class where oid = to_regclass('{LEDGER}')
            and relkind = 'r' and relpersistence = 'p' and not relrowsecurity
    ) then
        raise exception 'fulbo: invalid migration ledger relation';
    end if;
    if exists (
        select from pg_roles
        where rolname in ('anon', 'authenticated', 'service_role', 'authenticator',
            'supabase_auth_admin', 'fulbo_match_proposal')
          and (has_schema_privilege(rolname, 'fulbo_release', 'USAGE,CREATE')
            or has_table_privilege(rolname, '{LEDGER}', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or has_any_column_privilege(rolname, '{LEDGER}', 'SELECT,INSERT,UPDATE,REFERENCES'))
    ) then
        raise exception 'fulbo: migration ledger is exposed to an application role';
    end if;
    select count(*) into applied_count from {LEDGER};
    if applied_count < {baseline_length} or applied_count > {len(rows)} {count_check}
       or (select count(distinct position) from {LEDGER}) <> applied_count
       or exists (
           select from {LEDGER} current_row
           left join (values {manifest_values(rows)}) expected(position, version, filename, sha256)
           on current_row.position = expected.position
           where expected.position is null or current_row.position > applied_count
              or row(current_row.version, current_row.filename, current_row.sha256)
                     is distinct from row(expected.version, expected.filename, expected.sha256)
              or current_row.source is distinct from
                   case when current_row.position <= {baseline_length} then 'adopted' else 'applied' end
       ) then
        raise exception 'fulbo: ledger is not the required exact migration prefix';
    end if;
"""


def adoption_sql(baseline, rows):
    return f"""
{BEGIN}
{WRITE_TIMEOUTS}
set local search_path = pg_catalog;
{LOCK}
do $ledger$
begin
    if to_regnamespace('fulbo_release') is not null then
        raise exception 'fulbo: release schema already exists; refusing to adopt again';
    end if;
    if ({CATALOG}) is distinct from '{baseline["catalog_sha256"]}' then
        raise exception 'fulbo: database catalog does not match the pinned baseline';
    end if;
    {BASELINE_GRANTS}
    create schema fulbo_release;
    revoke all on schema fulbo_release from public, anon, authenticated, service_role, fulbo_match_proposal;
    create table {LEDGER} (
        position integer primary key check (position > 0),
        version text unique not null check (version ~ '^[0-9]{{14}}$'),
        filename text unique not null,
        sha256 text not null check (sha256 ~ '^[0-9a-f]{{64}}$'),
        source text not null check (source in ('adopted', 'applied')),
        recorded_at timestamptz not null default now()
    );
    revoke all on {LEDGER} from public, anon, authenticated, service_role, fulbo_match_proposal;
    insert into {LEDGER} (position, version, filename, sha256, source)
    select v.*, 'adopted' from (values {manifest_values(rows)}) as v;
end
$ledger$;
commit;
"""


def catalog_probe_sql(baseline):
    return f"""
begin read only;
set local statement_timeout = '15s';
set local search_path = pg_catalog;
select observed_sha256, observed_sha256 is not distinct from '{baseline["catalog_sha256"]}' as matches
from ({CATALOG}) observed(observed_sha256);
rollback;
"""


def release_sql(command, migrations, rows, baseline_length):
    verify = command == "verify"
    timeouts = "set local statement_timeout = '3s';" if verify else WRITE_TIMEOUTS
    pending = []
    if not verify:
        for position, migration in enumerate(migrations, 1):
            if position <= baseline_length:
                continue
            version, name, digest = migration.entry
            pending.append(f"""
    if applied_count < {position} then
        begin
            -- SPI rejects transaction control/nontransactional SQL. Hex keeps
            -- psql meta commands and quoting out of the client-side grammar.
            execute pg_catalog.convert_from(pg_catalog.decode('{migration.sql.hex()}', 'hex'), 'UTF8');
            insert into {LEDGER} (position, version, filename, sha256, source)
                values ({position}, '{version}', '{name}', '{digest}', 'applied');
        exception when others then
            raise exception 'fulbo: migration {version} failed (%)', sqlstate;
        end;
    end if;
""")
    return f"""
{BEGIN if not verify else "begin isolation level read committed read only;"}
{timeouts}
set local search_path = pg_catalog, public, extensions;
{LOCK if not verify else ""}
do $ledger$
declare applied_count integer;
begin
    {ledger_checks(rows, baseline_length, full=verify)}
    {"".join(pending)}
    {"" if verify else f"if applied_count < {len(rows)} then notify pgrst, 'reload schema'; end if;"}
    {"" if verify else ledger_checks(rows, baseline_length, full=True)}
end
$ledger$;
commit;
"""


URL_OPTIONS = {
    "sslmode": "PGSSLMODE",
    "sslrootcert": "PGSSLROOTCERT",
    "sslcert": "PGSSLCERT",
    "sslkey": "PGSSLKEY",
    "connect_timeout": "PGCONNECT_TIMEOUT",
    "channel_binding": "PGCHANNELBINDING",
    "target_session_attrs": "PGTARGETSESSIONATTRS",
}


def connection_environment():
    env = os.environ.copy()
    url = env.pop("DATABASE_URL", None)
    if url is not None:
        try:
            if any(ch.isspace() for ch in url) or re.search(r"%(?![a-fA-F0-9]{2})", url):
                raise ValueError
            parsed = urlsplit(url)
            if parsed.scheme not in ("postgresql", "postgres") or parsed.fragment:
                raise ValueError
            host = parsed.hostname
            database = unquote(parsed.path.removeprefix("/"), errors="strict")
            user = unquote(parsed.username or "", errors="strict")
            password = unquote(parsed.password or "", errors="strict")
            if not host or not database or not user or "," in host or "/" in database or "=" in database:
                raise ValueError
            options = parse_qsl(parsed.query, strict_parsing=True, encoding="utf-8", errors="strict")
            if any(key not in URL_OPTIONS for key, _ in options) or len(dict(options)) != len(options):
                raise ValueError
            connection = {
                "PGHOST": unquote(host, errors="strict"),
                "PGPORT": str(parsed.port or 5432),
                "PGDATABASE": database,
                "PGUSER": user,
                "PGPASSWORD": password,
                **{URL_OPTIONS[key]: value for key, value in options},
            }
            if any("\0" in value for value in connection.values()) or "," in connection["PGHOST"]:
                raise ValueError
        except (ValueError, UnicodeError):
            raise MigrationError("DATABASE_URL is not a supported PostgreSQL connection URI") from None
        for key in ("PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE", "PGPASSFILE", "PGOPTIONS"):
            env.pop(key, None)
        env.update(connection)
    elif not env.get("PGHOST") or not env.get("PGDATABASE") or not env.get("PGUSER"):
        raise MigrationError("set DATABASE_URL or explicit libpq PGHOST, PGDATABASE and PGUSER")
    env.setdefault("PGCONNECT_TIMEOUT", "5")
    env["PGCLIENTENCODING"] = "UTF8"
    return env


SAFE_PG_ERROR = re.compile(
    rb"^ERROR: +fulbo: (migration [0-9]{14} failed \([0-9A-Z]{5}\)|"
    rb"migration ledger missing; explicit adoption required|"
    rb"invalid migration ledger relation|"
    rb"migration ledger is exposed to an application role|"
    rb"ledger is not the required exact migration prefix|"
    rb"release schema already exists; refusing to adopt again|"
    rb"database catalog does not match the pinned baseline|"
    rb"baseline API or private privileges do not match)\r?$",
    re.MULTILINE,
)


def wait_for_database(env):
    # This loop never submits release SQL. A failed or indeterminate apply
    # after submission is surfaced to the operator without automatic replay.
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        try:
            probe = subprocess.run(
                ["pg_isready", "-q", "-t", "2"], env=env, capture_output=True, timeout=3,
            )
            if probe.returncode == 0:
                return
            if probe.returncode == 3:
                break
        except subprocess.TimeoutExpired:
            pass
        time.sleep(1)
    raise MigrationError("PostgreSQL did not become ready before migration submission")


def execute(sql, command):
    env = connection_environment()
    if command == "apply":
        wait_for_database(env)
    try:
        result = subprocess.run(
            ["psql", "-Xqw", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=terse"],
            input=sql.encode("utf-8"), capture_output=True, env=env,
            timeout=10 if command == "verify" else 180,
        )
    except subprocess.TimeoutExpired:
        raise MigrationError("PostgreSQL command timed out") from None
    if result.returncode:
        match = SAFE_PG_ERROR.search(result.stderr)
        if match:
            raise MigrationError(match[1].decode("ascii"))
        # Do not print arbitrary server text, migration content, or connection diagnostics.
        raise MigrationError(f"PostgreSQL command failed (psql exit {result.returncode})")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="command")
    for command in ("fingerprint", "apply", "verify", "adopt"):
        options = commands.add_parser(command)
        options.add_argument("--migrations", type=Path, default=HERE.parents[1] / "supabase/migrations")
        if command != "fingerprint":
            options.add_argument("--baseline", type=Path, default=HERE / "migration-baseline.json")
        if command == "adopt":
            options.add_argument("--confirm-baseline", required=True)
            export = options.add_mutually_exclusive_group()
            export.add_argument("--print-sql", action="store_true", help="print guarded adoption SQL without connecting")
            export.add_argument("--print-catalog-probe", action="store_true", help="print read-only catalog comparison SQL without connecting")
    args = parser.parse_args()
    try:
        migrations = load_migrations(args.migrations)
        rows = [migration.entry for migration in migrations]
        if args.command == "fingerprint":
            print(fingerprint(rows))
            return 0
        baseline, baseline_rows = load_baseline(args.baseline)
        if rows[:len(baseline_rows)] != baseline_rows:
            raise MigrationError("local migrations do not match the pinned baseline prefix")
        if args.command == "adopt":
            if args.confirm_baseline != baseline["manifest_sha256"]:
                raise MigrationError("confirmation does not match the pinned baseline")
            if args.print_catalog_probe:
                print(catalog_probe_sql(baseline), end="")
                return 0
            sql = adoption_sql(baseline, baseline_rows)
            if args.print_sql:
                print(sql, end="")
                return 0
        else:
            sql = release_sql(args.command, migrations, rows, len(baseline_rows))
        execute(sql, args.command)
    except MigrationError as error:
        print(f"migration runner: {error}", file=sys.stderr)
        return 1
    except (OSError, UnicodeError):
        print("migration runner: unable to read migration files or run psql", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
