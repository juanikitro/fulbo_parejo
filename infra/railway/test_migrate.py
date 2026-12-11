import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("migrate.py")
EXPECTED_BASELINE = "91c6e838ce589942930eb6616f29a8ff461fb3e309e01cab0f6ad384d0be30af"


def invoke(*args):
    return subprocess.run(
        [sys.executable, SCRIPT, *args],
        env={**os.environ, "DATABASE_URL": "invalid://fingerprint-must-not-connect"},
        text=True,
        capture_output=True,
    )


class MigrationCliTests(unittest.TestCase):
    def test_baseline_fingerprint_has_stable_format(self):
        # Fingerprint only the pinned files: migrations added after the baseline change the full fingerprint.
        baseline = json.loads(SCRIPT.with_name("migration-baseline.json").read_text(encoding="utf-8"))
        source = SCRIPT.parents[2] / "supabase/migrations"
        with tempfile.TemporaryDirectory() as directory:
            for _, name, _ in baseline["entries"]:
                shutil.copyfile(source / name, Path(directory) / name)
            result = invoke("fingerprint", "--migrations", directory)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, EXPECTED_BASELINE + "\n")

    def test_fingerprint_is_identical_across_checkout_line_endings(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "20270101000000_example.sql"
            path.write_bytes(b"select 1;\n")
            unix = invoke("fingerprint", "--migrations", directory)
            self.assertEqual(unix.returncode, 0, unix.stderr)
            path.write_bytes(b"select 1;\r\n")
            self.assertEqual(invoke("fingerprint", "--migrations", directory).stdout, unix.stdout)
            path.write_bytes(b"select 2;\n")
            self.assertNotEqual(invoke("fingerprint", "--migrations", directory).stdout, unix.stdout)

    def test_fingerprint_rejects_duplicate_versions(self):
        with tempfile.TemporaryDirectory() as directory:
            for name in ("20270101000000_first.sql", "20270101000000_second.sql"):
                (Path(directory) / name).write_bytes(b"select 1;\n")
            result = invoke("fingerprint", "--migrations", directory)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("duplicate migration version", result.stderr)
            self.assertEqual(result.stdout, "")

    def test_adoption_does_not_validate_a_database_without_confirmation(self):
        result = invoke("adopt", "--confirm-baseline", "0" * 64)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("does not match the pinned baseline", result.stderr)
        self.assertNotIn("invalid://", result.stderr)

    def test_adoption_exports_guarded_sql_without_database_credentials(self):
        result = invoke("adopt", "--confirm-baseline", EXPECTED_BASELINE, "--print-sql")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("migration", result.stdout)
        self.assertIn("20261210190000_match_history_substitutions.sql", result.stdout)
        self.assertTrue(result.stdout.rstrip().endswith("commit;"))
        self.assertNotIn("invalid://", result.stdout)

    def test_catalog_probe_exports_read_only_sql_without_connecting(self):
        result = invoke("adopt", "--confirm-baseline", EXPECTED_BASELINE, "--print-catalog-probe")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(result.stdout.lstrip().startswith("begin read only;"))
        self.assertTrue(result.stdout.rstrip().endswith("rollback;"))
        self.assertNotIn("fulbo_release.migrations", result.stdout)


if __name__ == "__main__":
    unittest.main()
