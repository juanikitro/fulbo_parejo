#!/bin/sh
# Runs INSIDE the container. Regenerates /work/android from /work/android/twa-manifest.json.
# Icons: if /work/icons exists, they are served locally and replace the manifest icon URLs
# (useful before the maskable icon is deployed); otherwise Bubblewrap fetches the URLs as written.
set -eu
cd /work/android
MANIFEST=/work/android/twa-manifest.json
TMP_MANIFEST=/tmp/twa-manifest.json
cp "$MANIFEST" "$TMP_MANIFEST"

if [ -d /work/icons ]; then
  node -e '
    require("http").createServer((req, res) => {
      const f = "/work/icons/" + require("path").basename(req.url);
      require("fs").readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, {"content-type": "image/png"}); res.end(d); } });
    }).listen(8099, "127.0.0.1");
  ' &
  SERVER=$!
  sleep 1
  node -e '
    const fs = require("fs"); const p = process.argv[1];
    const m = JSON.parse(fs.readFileSync(p, "utf8"));
    for (const k of ["iconUrl", "maskableIconUrl"]) if (m[k]) m[k] = "http://127.0.0.1:8099/" + m[k].split("/").pop();
    fs.writeFileSync(p, JSON.stringify(m, null, 2));
  ' "$TMP_MANIFEST"
fi

# --skipVersionUpgrade keeps versionCode/versionName exactly as written in twa-manifest.json.
bubblewrap update --skipVersionUpgrade --manifest="$TMP_MANIFEST" --directory=/work/android </dev/null
[ -z "${SERVER:-}" ] || kill "$SERVER" 2>/dev/null || true

# Bubblewrap stores sha1(twa-manifest.json); recompute it for the real manifest (not the temp one).
sha1sum "$MANIFEST" | cut -d' ' -f1 | tr -d '\n' > /work/android/manifest-checksum.txt
echo "Regenerated Android project from twa-manifest.json"
