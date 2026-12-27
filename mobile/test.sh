#!/bin/sh
set -eu
cd "$(dirname "$0")"
node pack.mjs
node check.mjs
tmp=$(mktemp -d)
trap 'rm -f "$tmp/solver" "$tmp/renderer"; rmdir "$tmp"' EXIT
clang++ -O3 -std=c++17 modules/arena/ios/Solver.cpp solver-check.cpp -o "$tmp/solver"
node parity.mjs "$tmp/solver"
if [ "$(uname -s)" = Darwin ]; then
  clang++ -O3 -std=c++17 -fobjc-arc -framework JavaScriptCore -framework Foundation \
    render-check.mm modules/arena/ios/Solver.cpp modules/arena/ios/GameStreams.cpp -lz -lcompression -o "$tmp/renderer"
  "$tmp/renderer"
fi
