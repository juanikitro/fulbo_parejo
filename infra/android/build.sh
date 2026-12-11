#!/bin/sh
# Runs INSIDE the container. Builds signed release artifacts from /work/android.
# Required env: BUBBLEWRAP_KEYSTORE_PASSWORD, BUBBLEWRAP_KEY_PASSWORD.
# Optional env: KEY_ALIAS (default from twa-manifest.json), keystore at /keys/upload.jks.
set -eu
cd /work/android
: "${BUBBLEWRAP_KEYSTORE_PASSWORD:?missing BUBBLEWRAP_KEYSTORE_PASSWORD}"
: "${BUBBLEWRAP_KEY_PASSWORD:?missing BUBBLEWRAP_KEY_PASSWORD}"
[ -f /keys/upload.jks ] || { echo "Keystore not found at /keys/upload.jks" >&2; exit 1; }

ALIAS_ARG=""
[ -z "${KEY_ALIAS:-}" ] || ALIAS_ARG="--signingKeyAlias=$KEY_ALIAS"

# Produces app-release-bundle.aab (Play upload) and app-release-signed.apk (sideload test).
# shellcheck disable=SC2086
bubblewrap build --manifest=/work/android/twa-manifest.json --directory=/work/android \
  --signingKeyPath=/keys/upload.jks $ALIAS_ARG </dev/null
ls -l app-release-bundle.aab app-release-signed.apk
