#!/usr/bin/env bash
# Paquet installable Vibe Browser : ZIP à charger en mode développeur (Chrome/Edge).
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(grep -m1 '"version"' manifest.json | sed -E 's/.*"version": "([^"]+)".*/\1/')
OUT="dist/vibe-browser-${VERSION}.zip"

rm -rf dist
mkdir -p dist
rm -f "$OUT"

zip -r "$OUT" \
  manifest.json \
  AppInfo.json \
  README.md \
  src \
  icons \
  native-host \
  -x '*.DS_Store' '*/node_modules/*' 'native-host/*.log' > /dev/null

echo "Paquet créé : $OUT"
unzip -l "$OUT" | tail -n 4
