#!/bin/sh
set -eu
cd "$(dirname "$0")"
node pack.mjs
node check.mjs
tmp=$(mktemp -d)
trap 'rm -f "$tmp/solver" "$tmp/renderer" "$tmp/rate" "$tmp/scene" "$tmp/"*.o; rmdir "$tmp"' EXIT
src=modules/arena/ios
clang++ -O3 -std=c++17 -c "$src/Solver.cpp" -o "$tmp/Solver.o"
clang++ -O3 -std=c++17 "$tmp/Solver.o" solver-check.cpp -o "$tmp/solver"
node parity.mjs "$tmp/solver"
if [ "$(uname -s)" = Darwin ]; then
  swiftc "$src/GameFrameRate.swift" frame-rate-check.swift -o "$tmp/rate"
  "$tmp/rate"
  for name in GameStreams BedFit; do
    clang++ -O3 -std=c++17 -c "$src/$name.cpp" -o "$tmp/$name.o"
  done
  clang++ -O3 -std=c++17 -fobjc-arc -framework JavaScriptCore -framework Foundation \
    render-check.mm "$tmp/"*.o -lz -lcompression -o "$tmp/renderer"
  "$tmp/renderer"
  swiftc -O -D SCENE_CHECK -swift-version 5 "$src/GameArchive.swift" "$src/GameFrameRate.swift" \
    "$src/MetalScene.swift" scene-check.swift "$tmp/"*.o -lc++ -lcompression -lz -o "$tmp/scene"
  "$tmp/scene" --verify-game --profile-motion
fi
