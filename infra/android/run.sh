#!/usr/bin/env bash
# Host-side wrapper (Git Bash / Linux / macOS). See docs/play-store.md.
#   infra/android/run.sh build [out-dir]    signed .aab + .apk (needs the env vars below)
#   infra/android/run.sh regenerate         rewrite android/ from android/twa-manifest.json
#
# build env: KEYSTORE=/abs/path/upload.jks  BUBBLEWRAP_KEYSTORE_PASSWORD  BUBBLEWRAP_KEY_PASSWORD  [KEY_ALIAS]
#
# Docker Desktop on this machine cannot bind-mount the repo path nor `docker cp` from it, so
# everything goes through a scratch copy outside the repo (docker create + docker cp).
set -euo pipefail

MODE="${1:-}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
IMAGE="fulbo-twa-build:1"
SCRATCH="$(mktemp -d)"
CID=""
win() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
cleanup() { [ -z "$CID" ] || docker rm -f "$CID" >/dev/null 2>&1 || true; rm -rf "$SCRATCH"; }
trap cleanup EXIT

[ "$MODE" = build ] || [ "$MODE" = regenerate ] || { echo "usage: $0 build [out-dir] | regenerate" >&2; exit 2; }

# 1. Image (context = scratch copy of infra/android).
mkdir -p "$SCRATCH/ctx" "$SCRATCH/android"
cp "$HERE/Dockerfile" "$HERE/build.sh" "$HERE/regenerate.sh" "$SCRATCH/ctx/"
docker build -t "$IMAGE" "$(win "$SCRATCH/ctx")"

# 2. Inputs: android/ project without generated outputs (and without secrets).
cp -r "$REPO/android/." "$SCRATCH/android/"
rm -rf "$SCRATCH/android/build" "$SCRATCH/android/app/build" "$SCRATCH/android/.gradle" \
       "$SCRATCH/android/app-release-"* "$SCRATCH/android/assetlinks.json"

if [ "$MODE" = build ]; then
  : "${KEYSTORE:?set KEYSTORE=/abs/path/to/upload.jks}"
  : "${BUBBLEWRAP_KEYSTORE_PASSWORD:?missing}" "${BUBBLEWRAP_KEY_PASSWORD:?missing}"
  OUT="${2:-$REPO/android-out}"
  mkdir -p "$SCRATCH/keys" "$OUT"
  cp "$KEYSTORE" "$SCRATCH/keys/upload.jks"
  # `-e NAME` without a value inherits it from this shell: passwords never appear in the command line.
  CID="$(docker create -e BUBBLEWRAP_KEYSTORE_PASSWORD -e BUBBLEWRAP_KEY_PASSWORD -e KEY_ALIAS "$IMAGE" build.sh)"
  docker cp "$(win "$SCRATCH/android")" "$CID:/work/android"
  docker cp "$(win "$SCRATCH/keys")" "$CID:/keys"
  docker start -a "$CID"
  docker cp "$CID:/work/android/app-release-bundle.aab" "$(win "$OUT")/"
  docker cp "$CID:/work/android/app-release-signed.apk" "$(win "$OUT")/"
  ls -l "$OUT"
else
  mkdir -p "$SCRATCH/icons"
  cp "$REPO/public/pwa-icon-512.png" "$REPO/public/pwa-icon-maskable-512.png" "$SCRATCH/icons/"
  CID="$(docker create "$IMAGE" regenerate.sh)"
  docker cp "$(win "$SCRATCH/android")" "$CID:/work/android"
  # Local icons only when RUN_LOCAL_ICONS=1 (before the maskable icon is deployed).
  [ "${RUN_LOCAL_ICONS:-0}" != 1 ] || docker cp "$(win "$SCRATCH/icons")" "$CID:/work/icons"
  docker start -a "$CID"
  mkdir -p "$SCRATCH/result"
  docker cp "$CID:/work/android/." "$(win "$SCRATCH/result")"
  # Replace the generated project (keeps twa-manifest.json identical: --skipVersionUpgrade).
  find "$REPO/android" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  cp -r "$SCRATCH/result/." "$REPO/android/"
fi
