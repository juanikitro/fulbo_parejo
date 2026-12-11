"""Exercise the deploy gates through their HTTP and shell interfaces."""

import http.client
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest


HERE = Path(__file__).resolve().parent
FINGERPRINT = "17" * 32
OTHER_FINGERPRINT = "ab" * 32
FAKE_RUNNER = """
from pathlib import Path
import sys
import time

mode = Path(__file__).with_name("state").read_text()
if sys.argv[1] == "fingerprint":
    print("%s")
elif sys.argv[1] == "verify":
    if mode == "timeout":
        time.sleep(20)
    sys.exit(0 if mode == "verified" else 1)
else:
    sys.exit(2)
""" % FINGERPRINT


class GateContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        work = tempfile.TemporaryDirectory(prefix="fulbo-migration-gate-")
        cls.addClassCleanup(work.cleanup)
        cls.folder = Path(work.name)
        cls.port = 8080
        cls.state = cls.folder / "state"
        cls.state.write_text("verified")
        (cls.folder / "migrate.py").write_text(FAKE_RUNNER)
        cls.ready = cls.folder / "migrations-ready.py"
        shutil.copyfile(HERE / cls.ready.name, cls.ready)
        cls.wait = cls.folder / "wait-for-migrations.sh"
        shutil.copyfile(HERE / cls.wait.name, cls.wait)
        cls.manifest = cls.folder / "migration-fingerprint"
        cls.manifest.write_text(FINGERPRINT + "\n")
        caddy = cls.folder / "caddy"
        caddy.write_text("#!/bin/sh\nprintf 'caddy-started %s\n' \"$*\"\n")
        caddy.chmod(0o755)
        cls.server = subprocess.Popen(
            [sys.executable, str(cls.ready)],
            env={**os.environ, "PORT": str(cls.port)},
        )
        cls.addClassCleanup(cls.stop_server)
        for _ in range(80):
            if cls.server.poll() is not None:
                raise RuntimeError("readiness server exited before listening")
            try:
                with socket.create_connection(("127.0.0.1", cls.port), timeout=0.1):
                    break
            except OSError:
                time.sleep(0.05)
        else:
            raise RuntimeError("readiness server did not listen")

    @classmethod
    def stop_server(cls):
        cls.server.terminate()
        cls.server.wait(timeout=3)

    def setUp(self):
        self.state.write_text("verified")

    def request(self, path, host="127.0.0.1"):
        connection = http.client.HTTPConnection(host, self.port, timeout=6)
        try:
            connection.request("GET", path)
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()

    def wait_for_ready(self, host="migrations.railway.internal"):
        return subprocess.run(
            ["sh", str(self.wait)],
            env={
                **os.environ,
                "PATH": str(self.folder) + os.pathsep + os.environ["PATH"],
                "MIGRATIONS_PRIVATE_HOST": host,
                "MIGRATIONS_WAIT_ATTEMPTS": "1",
            },
            capture_output=True,
            timeout=6,
        )

    def test_only_the_image_fingerprint_with_verified_ledger_is_ready(self):
        self.assertEqual(self.request(f"/ready/{FINGERPRINT}"), (200, FINGERPRINT.encode()))
        self.assertEqual(self.request(f"/ready/{FINGERPRINT}", "::1"), (200, FINGERPRINT.encode()))
        self.assertEqual(self.request(f"/ready/{OTHER_FINGERPRINT}"), (404, b"not found"))
        self.assertEqual(self.request(f"/ready/{FINGERPRINT}?x=1"), (404, b"not found"))
        self.assertEqual(self.request(f"//ready/{FINGERPRINT}"), (404, b"not found"))

    def test_lost_db_verification_revokes_readiness_in_the_running_service(self):
        self.assertEqual(self.request("/healthz"), (200, b"ok"))
        self.state.write_text("unavailable")
        self.assertEqual(self.request(f"/ready/{FINGERPRINT}"), (503, b"not ready"))
        self.assertEqual(self.request("/healthz"), (503, b"not ready"))

    def test_db_verification_cannot_hang_readiness(self):
        self.state.write_text("timeout")
        self.assertEqual(self.request(f"/ready/{FINGERPRINT}"), (503, b"not ready"))

    def test_sleep_stop_signal_exits_quietly(self):
        # Railway stops a sleeping service with SIGINT; a traceback there looks
        # like an error in logs and would trip error-log alerts.
        port = self.port + 1
        server = subprocess.Popen(
            [sys.executable, str(self.ready)],
            env={**os.environ, "PORT": str(port)},
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        self.addCleanup(lambda: server.poll() is None and server.kill())
        for _ in range(80):
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.1):
                    break
            except OSError:
                time.sleep(0.05)
        else:
            self.fail("second readiness server did not listen")
        server.send_signal(signal.SIGINT)
        stdout, stderr = server.communicate(timeout=5)
        self.assertEqual((server.returncode, stdout, stderr), (0, b"", b""))

    def test_web_gate_rejects_untrusted_and_unready_targets(self):
        if not shutil.which("curl"):
            self.fail("curl is required for the web gate fixture")
        accepted = self.wait_for_ready()
        self.assertEqual(accepted.returncode, 0, accepted.stderr)
        self.assertIn(b"caddy-started run --config /etc/caddy/Caddyfile --adapter caddyfile", accepted.stdout)
        self.manifest.write_text(OTHER_FINGERPRINT + "\n")
        self.addCleanup(self.manifest.write_text, FINGERPRINT + "\n")
        rejected = self.wait_for_ready()
        self.assertNotEqual(rejected.returncode, 0)
        self.assertNotIn(b"caddy-started", rejected.stdout)
        self.manifest.write_text(FINGERPRINT + "\n")
        for host in ("", "https://migrations.railway.internal", "migrations.railway.internal:8080",
                     "migrations.railway.internal.evil.invalid", "unavailable.railway.internal"):
            with self.subTest(host=host):
                self.assertNotEqual(self.wait_for_ready(host).returncode, 0)
        self.state.write_text("unavailable")
        self.assertNotEqual(self.wait_for_ready().returncode, 0)
