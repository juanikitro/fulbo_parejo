"""Exercise the backup entry point without a database or object store."""

import base64
from contextlib import redirect_stdout
import io
import json
import os
from pathlib import Path
import subprocess
import unittest
from unittest.mock import call, Mock, patch

import backup
import restore
from test_restore import BASE, ELO_SNAPSHOT, GUEST_RESULTS, MIGRATED, MIGRATED_RLS, PLAYER_ACCOUNTS, PUSH, RATING_STATE, toc


PRIVATE_HOST = "postgres.railway.internal"
OLD_BACKUP = "daily/20000101T000000Z-old.tar.gz.aesgcm"
TOC = toc(BASE)


class BackupTests(unittest.TestCase):
    def setUp(self):
        self.s3 = Mock()
        self.output = io.StringIO()
        self.seconds = 0.0
        self.commands = []
        self.probe_timeouts = []
        self.source_ready = True
        self.probe_result = 0
        self.dump_status = 0
        self.timeline_statuses = iter((b"f\n", b"f\n"))
        self.toc = TOC
        self.env = {
            "AWS_ENDPOINT_URL": "https://storage.example.invalid",
            "AWS_DEFAULT_REGION": "test",
            "BACKUP_BUCKET": "backup-test",
            "BACKUP_ENCRYPTION_KEY": base64.b64encode(bytes(32)).decode(),
            "BACKUP_PHASE": "scheduled",
            "PGHOST": PRIVATE_HOST,
            "SOURCE_CA_PEM": "fake test certificate",
        }
        self.s3.put_object.side_effect = self.put_object
        self.s3.get_paginator.return_value.paginate.side_effect = self.list_objects

    def put_object(self, *, Key, Body, **kwargs):
        self.s3.get_object.return_value = {"Body": io.BytesIO(Body)}
        self.new_key = Key

    def list_objects(self, *, Prefix, **kwargs):
        return ([{"Contents": [{"Key": self.new_key}, {"Key": OLD_BACKUP}]}]
                if Prefix == "daily/" else [])

    def pg_command(self, args, **kwargs):
        name = args[0]
        self.commands.append((name, os.environ["PGSSLMODE"]))
        if name == "pg_isready":
            self.probe_timeouts.append(kwargs["timeout"])
            status = self.probe_result() if callable(self.probe_result) else self.probe_result
            if status is None:
                self.advance_clock(kwargs["timeout"])
                raise subprocess.TimeoutExpired(args, kwargs["timeout"], stderr=b"redact-this")
            self.source_ready = status == 0
            return subprocess.CompletedProcess(args, status, b"", b"redact-this")
        if name == "pg_dump":
            if not self.source_ready:
                return subprocess.CompletedProcess(args, 1, b"", b"redact-this")
            if self.dump_status:
                return subprocess.CompletedProcess(args, self.dump_status, b"", b"redact-this")
            Path(args[args.index("--file") + 1]).write_bytes(b"fixture database archive")
        if name == "pg_dumpall":
            kwargs["stdout"].write(b"fixture roles")
        output = next(self.timeline_statuses) if name == "psql" else self.toc if name == "pg_restore" else b""
        return subprocess.CompletedProcess(args, 0, output)

    def advance_clock(self, duration):
        self.seconds += duration

    def run_backup(self):
        with (
            patch.dict(os.environ, self.env, clear=True),
            patch("backup.boto3.client", return_value=self.s3),
            patch("backup.os.umask"),
            patch("backup.subprocess.run", side_effect=self.pg_command),
            patch("time.monotonic", side_effect=lambda: self.seconds),
            patch("time.sleep", side_effect=self.advance_clock),
            redirect_stdout(self.output),
        ):
            backup.main()

    def test_sleeping_railway_database_can_wake_before_export(self):
        self.source_ready = False
        statuses = iter((2, 1, 0))
        self.probe_result = lambda: next(statuses)

        self.run_backup()

        self.assertEqual(self.commands, [
            ("pg_isready", "disable"), ("pg_isready", "disable"), ("pg_isready", "disable"),
            ("psql", "disable"), ("pg_dump", "disable"), ("psql", "disable"),
            ("pg_restore", "disable"), ("pg_dumpall", "disable"),
        ])
        self.assertIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())
        # Railway renders a JSON log line by its "message" field; without it the
        # success event shows as a blank line and plain-text log search misses it.
        roundtrip = [json.loads(line) for line in self.output.getvalue().splitlines()
                     if "ENCRYPTED_BACKUP_ROUNDTRIP_OK" in line]
        self.assertEqual([event["message"] for event in roundtrip], ["ENCRYPTED_BACKUP_ROUNDTRIP_OK"])
        self.assertEqual(roundtrip[0]["event"], "ENCRYPTED_BACKUP_ROUNDTRIP_OK")
        self.s3.put_object.assert_called_once()
        self.s3.delete_object.assert_called_once_with(Bucket="backup-test", Key=OLD_BACKUP)
        self.assertLess(
            self.s3.mock_calls.index(call.get_object(Bucket="backup-test", Key=self.new_key)),
            self.s3.mock_calls.index(call.delete_object(Bucket="backup-test", Key=OLD_BACKUP)),
        )
        self.assertNotIn("redact-this", self.output.getvalue())

    def test_unavailable_railway_database_does_not_replace_previous_backup(self):
        self.probe_result = None

        with self.assertRaisesRegex(RuntimeError, "did not become ready within 60 seconds"):
            self.run_backup()

        self.assertEqual(self.seconds, 60)
        self.assertTrue(all(0 < timeout <= 5 for timeout in self.probe_timeouts))
        self.assertTrue(all(name == "pg_isready" for name, _ in self.commands))
        self.s3.put_object.assert_not_called()
        self.s3.delete_object.assert_not_called()
        self.assertNotIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())

    def test_invalid_readiness_probe_fails_without_retrying_or_exporting(self):
        self.probe_result = 3

        with self.assertRaisesRegex(RuntimeError, "readiness probe failed \\(exit 3\\)"):
            self.run_backup()

        self.assertEqual(self.commands, [("pg_isready", "disable")])
        self.assertEqual(self.seconds, 0)
        self.s3.put_object.assert_not_called()
        self.s3.delete_object.assert_not_called()

    def test_ready_railway_database_exports_immediately(self):
        self.run_backup()

        self.assertEqual(self.commands, [
            ("pg_isready", "disable"), ("psql", "disable"), ("pg_dump", "disable"), ("psql", "disable"),
            ("pg_restore", "disable"), ("pg_dumpall", "disable"),
        ])
        self.assertEqual(self.seconds, 0)
        self.assertIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())
        self.s3.put_object.assert_called_once()

    def test_dump_failure_after_railway_readiness_is_not_retried(self):
        self.dump_status = 1

        with self.assertRaisesRegex(RuntimeError, "pg_dump failed with exit code 1"):
            self.run_backup()

        self.assertEqual(self.commands, [("pg_isready", "disable"), ("psql", "disable"), ("pg_dump", "disable")])
        self.s3.put_object.assert_not_called()
        self.s3.delete_object.assert_not_called()
        self.assertNotIn("redact-this", self.output.getvalue())

    def test_external_database_uses_verified_tls_without_railway_probe(self):
        self.env["PGHOST"] = "external.example.invalid"

        self.run_backup()

        self.assertEqual(self.commands, [
            ("psql", "verify-full"), ("pg_dump", "verify-full"), ("psql", "verify-full"),
            ("pg_restore", "verify-full"),
            ("pg_dumpall", "verify-full"),
        ])
        self.assertIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())
        self.s3.put_object.assert_called_once()
        self.s3.delete_object.assert_called_once_with(Bucket="backup-test", Key=OLD_BACKUP)

    def test_full_migrated_archive_is_uploaded_and_retained(self):
        self.timeline_statuses = iter((b"t\n", b"t\n"))
        self.toc = toc(BASE + MIGRATED + MIGRATED_RLS)
        self.run_backup()
        self.s3.put_object.assert_called_once()
        self.s3.delete_object.assert_called_once_with(Bucket="backup-test", Key=OLD_BACKUP)

    def test_bayesian_archive_with_elo_snapshot_is_uploaded_and_retained(self):
        self.timeline_statuses = iter((b"t\n", b"t\n"))
        self.toc = toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT)
        self.run_backup()
        self.assertIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())
        self.s3.put_object.assert_called_once()
        self.s3.delete_object.assert_called_once_with(Bucket="backup-test", Key=OLD_BACKUP)

    def test_elo_snapshot_without_row_security_is_not_uploaded(self):
        self.timeline_statuses = iter((b"t\n", b"t\n"))
        self.toc = toc(BASE + MIGRATED + MIGRATED_RLS
                       + tuple(entry for entry in ELO_SNAPSHOT if not entry.startswith("ROW SECURITY ")))
        with self.assertRaisesRegex(RuntimeError, "inventory"):
            self.run_backup()
        self.s3.put_object.assert_not_called()
        self.s3.delete_object.assert_not_called()

    def test_archive_with_guest_results_is_uploaded_and_retained(self):
        self.timeline_statuses = iter((b"t\n", b"t\n"))
        self.toc = toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS)
        self.run_backup()
        self.assertIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())
        self.s3.put_object.assert_called_once()

    def test_archive_with_rating_state_is_uploaded_and_retained(self):
        self.timeline_statuses = iter((b"t\n", b"t\n"))
        self.toc = toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE)
        self.run_backup()
        self.assertIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())
        self.s3.put_object.assert_called_once()

    def test_archive_with_player_accounts_is_uploaded_and_retained(self):
        self.timeline_statuses = iter((b"t\n", b"t\n"))
        self.toc = toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE + PLAYER_ACCOUNTS)
        self.run_backup()
        self.assertIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())
        self.s3.put_object.assert_called_once()

    def test_archive_with_push_tables_is_uploaded_and_retained(self):
        self.timeline_statuses = iter((b"t\n", b"t\n"))
        self.toc = toc(BASE + MIGRATED + MIGRATED_RLS + ELO_SNAPSHOT + GUEST_RESULTS + RATING_STATE + PLAYER_ACCOUNTS + PUSH)
        self.run_backup()
        self.assertIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())
        self.s3.put_object.assert_called_once()

    def test_backup_and_restore_reject_same_partial_lineage_before_upload_or_retention(self):
        full = BASE + MIGRATED + MIGRATED_RLS
        timeline_only = tuple(entry for entry in full if "match_proposal_private" not in entry
                              and "get_roster_role" not in entry and "proposal_roster_catalog" not in entry)
        rejected = {
            "timeline only": timeline_only,
            "missing namespace ACL": tuple(entry for entry in full if not entry.startswith("ACL - SCHEMA match_proposal_private ")),
            "missing function ACL": tuple(entry for entry in full if not entry.startswith("ACL match_proposal_private FUNCTION proposal_inputs(")),
            "missing exact function": tuple(entry for entry in full if not entry.startswith("FUNCTION match_proposal_private proposal_inputs(")),
            "wrong function overload": tuple(entry.replace("proposal_inputs(uuid, uuid, uuid[])", "proposal_inputs(uuid, uuid, text[])")
                                            for entry in full),
            "missing sequence state": tuple(entry for entry in full if not entry.startswith("SEQUENCE SET ")),
        }
        for case, entries in rejected.items():
            with self.subTest(case=case):
                self.setUp()
                self.timeline_statuses = iter((b"t\n", b"t\n"))
                self.toc = toc(entries)
                with self.assertRaisesRegex(RuntimeError, "incomplete.*lineage"):
                    self.run_backup()
                with self.assertRaisesRegex(RuntimeError, "incomplete.*lineage"):
                    restore.archive_plan(self.toc)
                self.s3.put_object.assert_not_called()
                self.s3.get_paginator.assert_not_called()
                self.s3.delete_object.assert_not_called()
                self.assertNotIn("ENCRYPTED_BACKUP_ROUNDTRIP_OK", self.output.getvalue())

    def test_migration_during_dump_preserves_previous_backup_if_archive_has_no_timeline(self):
        self.timeline_statuses = iter((b"f\n", b"t\n"))
        with self.assertRaisesRegex(RuntimeError, "incomplete.*lineage"):
            self.run_backup()
        self.s3.put_object.assert_not_called()
        self.s3.delete_object.assert_not_called()

    def test_invalid_encryption_key_stops_before_object_store_or_database(self):
        self.env["BACKUP_ENCRYPTION_KEY"] = base64.b64encode(bytes(31)).decode()
        with self.assertRaisesRegex(ValueError, "must encode 32 bytes"):
            self.run_backup()
        self.s3.head_bucket.assert_not_called()
        self.assertEqual(self.commands, [])


if __name__ == "__main__":
    unittest.main()
