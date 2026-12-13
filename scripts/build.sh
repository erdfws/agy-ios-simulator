#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT_DIR/bin"

echo "Compiling native/ios-sim-bridge.swift -> bin/ios-sim-bridge ..."
swiftc \
  -O \
  -framework Foundation \
  -framework IOSurface \
  -framework CoreGraphics \
  -framework ImageIO \
  -framework UniformTypeIdentifiers \
  -framework AppKit \
  -o "$ROOT_DIR/bin/ios-sim-bridge" \
  "$ROOT_DIR/native/ios-sim-bridge.swift"

chmod +x "$ROOT_DIR/bin/ios-sim-bridge"
echo "Built $ROOT_DIR/bin/ios-sim-bridge"
