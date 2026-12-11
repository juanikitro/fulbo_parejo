"""Serve only the verified migration manifest of this release on Railway's private network."""

from http.server import BaseHTTPRequestHandler, HTTPServer
import os
from pathlib import Path
import re
import signal
import socket
import subprocess
import sys

RUNNER = Path(__file__).with_name("migrate.py")


def verify():
    # The child may have started psql. Terminate the whole probe on timeout.
    try:
        with subprocess.Popen(
            (sys.executable, str(RUNNER), "verify"),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        ) as probe:
            try:
                return probe.wait(timeout=4) == 0
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(probe.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                return False
    except OSError:
        return False


class ReadyServer(HTTPServer):
    # Railway environments may use IPv6-only private DNS or dual stack.
    address_family = socket.AF_INET6
    request_queue_size = 8

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()

    def get_request(self):
        connection, address = super().get_request()
        connection.settimeout(2)
        return connection, address

    def handle_error(self, request, client_address):
        # Request strings and exception details are not useful in deployment logs.
        pass


class ReadyHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        ready_path = f"/ready/{self.server.fingerprint}"
        # Compare the raw request target; the standard handler normalizes leading slashes.
        target = self.requestline.split()[1]
        if target not in ("/healthz", ready_path):
            self.reply(404, b"not found")
        elif not verify():
            self.reply(503, b"not ready")
        else:
            self.reply(200, b"ok" if target == "/healthz" else self.server.fingerprint.encode("ascii"))

    def reply(self, status, body):
        self.send_response(status)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        # Never mirror request contents into platform logs.
        pass


def main():
    try:
        fingerprint = subprocess.check_output(
            (sys.executable, str(RUNNER), "fingerprint"),
            stderr=subprocess.DEVNULL,
            timeout=4,
            text=True,
        ).strip()
        if not re.fullmatch(r"[0-9a-f]{64}", fingerprint):
            raise ValueError
        port = int(os.environ.get("PORT", "8080"))
        if not 1 <= port <= 65535:
            raise ValueError
        with ReadyServer(("::", port), ReadyHandler) as server:
            server.fingerprint = fingerprint
            server.serve_forever()
    except KeyboardInterrupt:
        # Railway stops a sleeping service with SIGINT: a normal, quiet exit.
        return
    except (OSError, ValueError, subprocess.SubprocessError):
        sys.exit("Migration readiness could not start")


if __name__ == "__main__":
    main()
