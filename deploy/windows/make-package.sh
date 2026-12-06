#!/bin/bash
# Builds the Windows install package on the Mac: release/counselling-windows-YYYYMMDD.zip
# It holds the server, the web app and the Windows scripts, with Windows versions of the libraries,
# so the campus PC needs only Node.js. It never includes server/data (no student records, no passwords).
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO=$PWD
STAGE_PARENT=$(mktemp -d)
STAGE=$STAGE_PARENT/Counselling
OUT=$REPO/release/counselling-windows-$(date +%Y%m%d).zip
trap 'rm -rf "$STAGE_PARENT"' EXIT

echo "== Building the web app"
(cd mobile && npx expo export -p web >/dev/null)

echo "== Copying the app"
mkdir -p "$STAGE/app/server" "$STAGE/app/mobile" "$STAGE/app/windows"
cp -R server/src server/package.json server/package-lock.json "$STAGE/app/server/"
cp -R mobile/dist "$STAGE/app/mobile/dist"
cp deploy/windows/*.ps1 deploy/windows/*.cmd deploy/windows/counselling.env.example deploy/windows/WINDOWS-SETUP.md "$STAGE/app/windows/"
cp deploy/windows/WINDOWS-SETUP.md "$STAGE/READ-ME-FIRST.md"

echo "== Getting the Windows (64-bit) versions of the server libraries"
(cd "$STAGE/app/server" && npm ci --omit=dev --os=win32 --cpu=x64 --ignore-scripts --no-audit --no-fund --loglevel=error)
test -d "$STAGE/app/server/node_modules/@napi-rs/canvas-win32-x64-msvc" || { echo "Missing the Windows PDF library"; exit 1; }
rm -rf "$STAGE/app/server/node_modules/@napi-rs/canvas-darwin-"*

# Windows needs CRLF line endings in .cmd files (labels and goto misbehave without them); the rest for Notepad.
for f in "$STAGE"/app/windows/* "$STAGE/READ-ME-FIRST.md"; do perl -pi -e 's/\r?\n/\r\n/' "$f"; done

if find "$STAGE" \( -name '*.db' -o -name '*.db-wal' -o -name '.jwt-secret' -o -name '*.db.enc' \) | grep -q .; then
  echo "A database or secret file got into the package; stopping."; exit 1
fi

mkdir -p release
rm -f "$OUT"
(cd "$STAGE_PARENT" && zip -qr -X "$OUT" Counselling)
echo "== Package: $OUT ($(du -h "$OUT" | cut -f1))"
