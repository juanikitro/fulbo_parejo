#!/bin/sh
set -eu

# This wrapper is activated only by the opt-in Railway web configuration.
host=${MIGRATIONS_PRIVATE_HOST:-}
case "$host" in
    ""|*[!a-z0-9.-]*) echo "Invalid migration readiness host" >&2; exit 1 ;;
esac
if ! printf '%s\n' "$host" | grep -Eq '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.railway\.internal$'; then
    echo "Invalid migration readiness host" >&2
    exit 1
fi

manifest_file="$(dirname "$0")/migration-fingerprint"
fingerprint="$(cat "$manifest_file")"
case "$fingerprint" in
    *[!0-9a-f]*) echo "Invalid migration fingerprint" >&2; exit 1 ;;
esac
if [ "${#fingerprint}" -ne 64 ]; then
    echo "Invalid migration fingerprint" >&2
    exit 1
fi

# 36 attempts at up to 5s each with up to 35 2s delays: under the 300s web health check.
attempts=${MIGRATIONS_WAIT_ATTEMPTS:-36}
case "$attempts" in
    ""|*[!0-9]*) echo "Invalid migration readiness retry count" >&2; exit 1 ;;
esac
if [ "${#attempts}" -gt 2 ] || [ "$attempts" -lt 1 ] || [ "$attempts" -gt 36 ]; then
    echo "Invalid migration readiness retry count" >&2
    exit 1
fi

expected="$(printf '%s\n200' "$fingerprint")"
while [ "$attempts" -gt 0 ]; do
    if response="$(curl -q --silent --fail --max-time 5 --connect-timeout 2 --max-filesize 128 \
        --noproxy '*' --proto '=http' --write-out '\n%{http_code}' \
        "http://$host:8080/ready/$fingerprint")" && [ "$response" = "$expected" ]; then
        echo "Migration release verified"
        exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
    fi
    attempts=$((attempts - 1))
    if [ "$attempts" -gt 0 ]; then
        sleep 2
    fi
done
echo "Migration release did not become ready; web was not started" >&2
exit 1
