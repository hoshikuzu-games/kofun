#!/bin/sh
# 3D の飾り (Three.js を含む) を public/fx3d.js にまとめる。three / esbuild は一時フォルダに入れるだけで、リポジトリには入れない
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
TMP=$(mktemp -d)
cp "$HERE/fx3d.src.js" "$TMP/"
(cd "$TMP" && npm init -y >/dev/null && npm i three esbuild >/dev/null 2>&1 && npx esbuild fx3d.src.js --bundle --minify --format=esm --outfile=fx3d.js)
cp "$TMP/fx3d.js" "$HERE/../public/fx3d.js"
rm -rf "$TMP"
