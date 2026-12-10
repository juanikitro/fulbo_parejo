"""Restore a verified archive ONLY into the empty, private Fulbo destination.

Auth remains stopped throughout this rehearsal. Source credentials are not used.
Only the allowlisted schemas for the detected archive generation are imported.
"""
import base64
from dataclasses import dataclass
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

import boto3
from botocore.config import Config
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

APP_TABLES = {
    "admin_users", "match_participants", "match_results", "matches", "players",
    "roster_access", "roster_invitations", "roster_preferences", "rosters",
}
PRIVATE_NAMESPACE_ENTRIES = (b"SCHEMA - match_proposal_private ", b"ACL - SCHEMA match_proposal_private ")
POST_PRIVACY_MARKERS = (
    b"TABLE fulbo_parejo player_rating_events ",
    b"TABLE DATA fulbo_parejo player_rating_events ",
    b"SEQUENCE fulbo_parejo rating_timeline_order ",
    b"SEQUENCE SET fulbo_parejo rating_timeline_order ",
    b"FUNCTION fulbo_parejo update_roster_player(",
    b"FUNCTION fulbo_parejo reset_player_learning(",
    b"FUNCTION fulbo_parejo get_roster_role(",
    b"FUNCTION fulbo_parejo proposal_roster_catalog(",
    b"FUNCTION match_proposal_private roster_role(",
    b"FUNCTION match_proposal_private proposal_inputs(",
) + PRIVATE_NAMESPACE_ENTRIES
EMPTY_DESTINATION = """
SELECT (SELECT count(*) FROM auth.users),
       (SELECT count(*) FROM pg_namespace WHERE nspname = 'fulbo_parejo'),
       (SELECT count(*) FROM pg_namespace WHERE nspname = 'match_proposal_private');
"""
DEDICATED_ROLE = """
SELECT EXISTS (
  SELECT 1 FROM pg_roles r WHERE r.rolname = 'fulbo_match_proposal'
    AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole
             OR r.rolreplication OR r.rolinherit)
    AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)
);
"""


@dataclass(frozen=True)
class ArchivePlan:
    selection: tuple[str, ...]
    tables: tuple[str, ...]
    migrated: bool


def archive_plan(toc):
    """Reject unknown application inventories or incomplete migration families."""
    rows = re.findall(rb"^\d+; \d+ \d+ ([^\r\n]+)", toc, flags=re.MULTILINE)
    present = [any(row.startswith(entry) for row in rows) for entry in POST_PRIVACY_MARKERS]
    migrated = any(present) or any(b" match_proposal_private " in row for row in rows)
    if migrated and not all(present):
        raise RuntimeError("Archive has an incomplete rating/private proposal migration lineage")
    expected = APP_TABLES | ({"player_rating_events"} if migrated else set())
    actual = {row.split()[2].decode("ascii") for row in rows if row.startswith(b"TABLE fulbo_parejo ")}
    expected_entries = [b"TABLE DATA auth users "] + [
        f"{kind} fulbo_parejo {table} ".encode()
        for kind in ("TABLE DATA", "ROW SECURITY") for table in expected
    ]
    if actual != expected or any(not any(row.startswith(entry) for row in rows) for entry in expected_entries):
        raise RuntimeError("Archive application or Auth inventory is incompatible")
    schemas = ("auth", "fulbo_parejo", "match_proposal_private") if migrated else ("auth", "fulbo_parejo")
    return ArchivePlan(tuple(f"--schema={schema}" for schema in schemas), tuple(sorted(expected)), migrated)


def timeline_state(sql):
    matches = re.findall(
        rb"^SELECT pg_catalog\.setval\('fulbo_parejo\.rating_timeline_order', (-?\d+), (true|false)\);\r?$",
        sql, flags=re.MULTILINE,
    )
    if len(matches) != 1:
        raise RuntimeError("Expected exactly one rating timeline sequence state")
    value, called = matches[0]
    return int(value), called == b"true"


def require_empty_destination(psql, runner):
    if runner(psql + ["-c", EMPTY_DESTINATION]).strip() != b"0|0|0":
        raise RuntimeError("Destination is not empty; refusing to replace existing users or application data")


def run(args):
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode:
        # Print SQL error category, not statement/data contents or credentials.
        errors = re.findall(rb"(?:ERROR|FATAL):\s*([^\n]+)", result.stderr)
        safe = [e.decode(errors="replace") for e in errors
                if not any(word in e.lower() for word in [b"password", b"key", b"row", b"value"])]
        print(json.dumps({"message": "RESTORE_COMMAND_FAILED", "program": args[0], "errors": safe}), flush=True)
        raise RuntimeError(f"{args[0]} exited {result.returncode}")
    return result.stdout


def copies(sql):
    """Hash COPY row multisets without logging their contents."""
    result = {}
    current = None
    rows = []
    for line in sql.splitlines():
        if current is not None:
            if line == b"\\.":
                key = current.decode()
                if key in result:
                    raise RuntimeError("Duplicate COPY data in archive")
                result[key] = {"rows": len(rows), "sha256": hashlib.sha256(b"\n".join(sorted(rows))).hexdigest()}
                current = None
                rows = []
            else:
                rows.append(line)
        elif line.startswith(b"COPY ") and line.endswith(b" FROM stdin;"):
            current = line
    if current is not None:
        raise RuntimeError("Unterminated COPY in archive")
    if not result:
        raise RuntimeError("No COPY data found")
    return result


def prepare_archive(dump, psql, runner=run):
    toc = runner(["pg_restore", "--list", str(dump)])
    plan = archive_plan(toc)
    require_empty_destination(psql, runner)
    if plan.migrated and runner(psql + ["-c", DEDICATED_ROLE]).strip() != b"t":
        raise RuntimeError("Destination is missing a valid dedicated proposal role")
    sql = runner(["pg_restore", "--file=-", *plan.selection, str(dump)])
    expected = copies(sql)
    expected_tables = {f"COPY fulbo_parejo.{table} (" for table in plan.tables} | {"COPY auth.users ("}
    if any(not any(key.startswith(table) for key in expected) for table in expected_tables):
        raise RuntimeError("Selected archive is missing required table rows")
    expected_sequence = None
    if plan.migrated:
        expected_sequence = timeline_state(sql)
        # --schema filters objects *inside* the schema but drops the namespace
        # definition and namespace ACL. Recover those exact two TOC entries.
        entries = [line for line in toc.splitlines()
                   if re.sub(rb"^\d+; \d+ \d+ ", b"", line).startswith(PRIVATE_NAMESPACE_ENTRIES)]
        if len(entries) != len(PRIVATE_NAMESPACE_ENTRIES):
            raise RuntimeError("Archive has ambiguous private namespace metadata")
        with tempfile.TemporaryDirectory(prefix="fulbo-restore-toc-") as directory:
            selected = Path(directory) / "namespace.list"
            selected.write_bytes(b"\n".join(entries) + b"\n")
            namespace = runner(["pg_restore", "--file=-", "--use-list", str(selected), str(dump)])
        if (b"CREATE SCHEMA match_proposal_private;" not in namespace or
                b"GRANT USAGE ON SCHEMA match_proposal_private TO fulbo_match_proposal;" not in namespace):
            raise RuntimeError("Archive is missing the private schema definition or dedicated grant")
        sql = namespace + b"\n" + sql
    return plan, sql, expected, expected_sequence


def post_restore_checks(plan):
    names = ", ".join(f"'{table}'" for table in plan.tables)
    checks = f"""
    IF (SELECT array_agg(c.relname::text ORDER BY c.relname::text COLLATE "C")
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'fulbo_parejo' AND c.relkind = 'r') IS DISTINCT FROM ARRAY[{names}]
       OR EXISTS (
         SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'fulbo_parejo' AND c.relkind = 'r' AND NOT c.relrowsecurity
       ) THEN RAISE EXCEPTION 'Restored application RLS inventory mismatch'; END IF;
    """
    if plan.migrated:
        checks += """
        IF NOT has_schema_privilege('fulbo_match_proposal', 'match_proposal_private', 'USAGE')
           OR has_schema_privilege('fulbo_match_proposal', 'match_proposal_private', 'CREATE')
           OR NOT has_function_privilege('fulbo_match_proposal',
               'match_proposal_private.proposal_inputs(uuid,uuid,uuid[])', 'EXECUTE')
           OR has_function_privilege('fulbo_match_proposal',
               'match_proposal_private.roster_role(uuid,uuid)', 'EXECUTE')
           OR EXISTS (
             SELECT 1 FROM unnest(ARRAY['anon','authenticated']) actor
             WHERE has_schema_privilege(actor, 'match_proposal_private', 'USAGE, CREATE')
               OR has_function_privilege(actor, 'match_proposal_private.proposal_inputs(uuid,uuid,uuid[])', 'EXECUTE')
               OR has_function_privilege(actor, 'match_proposal_private.roster_role(uuid,uuid)', 'EXECUTE')
           )
           OR EXISTS (
             SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname IN ('auth','fulbo_parejo') AND c.relkind IN ('r','p','v','m','f')
               AND (has_table_privilege('fulbo_match_proposal', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                    OR has_any_column_privilege('fulbo_match_proposal', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))
           ) THEN RAISE EXCEPTION 'Restored private proposal grants do not match the contract'; END IF;
        """
    return f"DO $restore$ BEGIN {checks} END $restore$;"


def restore_archive(dump, root, psql, runner=run):
    plan, sql, expected, expected_sequence = prepare_archive(dump, psql, runner)
    restore_sql = root / "restore.sql"
    restore_sql.write_bytes(sql)
    # Recheck in the same transaction as the DROP. The destination must still
    # be isolated from all writers; Auth remains stopped throughout recovery.
    start = """
    DO $restore$ BEGIN
      IF EXISTS (SELECT 1 FROM auth.users)
         OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname IN ('fulbo_parejo','match_proposal_private'))
      THEN RAISE EXCEPTION 'Restore destination is no longer empty'; END IF;
    END $restore$;
    DROP SCHEMA auth CASCADE;
    """
    if b"CREATE SCHEMA auth;" not in sql:
        start += " CREATE SCHEMA auth AUTHORIZATION supabase_admin;"
    if b"CREATE SCHEMA fulbo_parejo;" not in sql:
        start += " CREATE SCHEMA fulbo_parejo AUTHORIZATION postgres;"
    start += " GRANT USAGE ON SCHEMA fulbo_parejo TO authenticated, service_role;"
    start += " GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres;"
    start += " GRANT ALL ON SCHEMA auth TO supabase_auth_admin, dashboard_user;"
    print("RESTORE_TRANSACTION_START", flush=True)
    runner(psql + ["--single-transaction", "-c", start, "-f", str(restore_sql), "-c", post_restore_checks(plan)])
    restored = runner(["pg_dump", "--data-only", *plan.selection])
    actual = copies(restored)
    if actual != expected:
        raise RuntimeError("Restored row multisets differ from archive; do not open traffic")
    if plan.migrated and timeline_state(restored) != expected_sequence:
        raise RuntimeError("Restored rating timeline sequence state differs; do not open traffic")
    return plan, actual


def main():
    os.umask(0o077)
    if os.environ["PGHOST"] != "postgres.railway.internal" or os.environ["RAILWAY_PROJECT_ID"] != "e928083d-6d77-4cc1-8900-d80a8c8aaca3":
        raise RuntimeError("Restore is restricted to the private Fulbo destination")
    os.environ["PGOPTIONS"] = "-c statement_timeout=120000"
    psql = ["psql", "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1"]
    require_empty_destination(psql, run)
    s3 = boto3.client("s3", endpoint_url=os.environ["AWS_ENDPOINT_URL"], region_name=os.environ["AWS_DEFAULT_REGION"],
                      config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}, connect_timeout=10, read_timeout=30))
    payload = s3.get_object(Bucket=os.environ["BACKUP_BUCKET"], Key=os.environ["RESTORE_OBJECT_KEY"])["Body"].read()
    if hashlib.sha256(payload).hexdigest() != os.environ["RESTORE_SHA256"] or payload[:8] != b"FULBOBK1":
        raise RuntimeError("Archive checksum or format mismatch")
    key = base64.b64decode(os.environ["BACKUP_ENCRYPTION_KEY"], validate=True)
    plaintext = AESGCM(key).decrypt(payload[8:20], payload[20:], payload[:8])
    with tempfile.TemporaryDirectory(prefix="fulbo-restore-") as folder:
        root = Path(folder)
        with tarfile.open(fileobj=io.BytesIO(plaintext), mode="r:gz") as archive:
            manifest = json.load(archive.extractfile("manifest.json"))
            data = archive.extractfile("database.dump").read()
        if hashlib.sha256(data).hexdigest() != manifest["files"]["database.dump"]["sha256"]:
            raise RuntimeError("Inner database checksum mismatch")
        dump = root / "database.dump"
        dump.write_bytes(data)
        plan, actual = restore_archive(dump, root, psql)
        print(json.dumps({"message": "RESTORE_DATA_EXACT_MATCH", "tables": len(actual),
                          "rows": sum(t["rows"] for t in actual.values()), "app_rls_tables": len(plan.tables),
                          "rating_timeline_verified": plan.migrated,
                          "archive": os.environ["RESTORE_OBJECT_KEY"]}), flush=True)


if __name__ == "__main__":
    main()
