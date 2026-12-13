#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PLUGIN_NAME="ios-simulator"
TARGET_DIR="$HOME/.gemini/config/plugins/$PLUGIN_NAME"

"$ROOT_DIR/scripts/build.sh"

mkdir -p "$HOME/.gemini/config/plugins"
if [ -L "$TARGET_DIR" ]; then
  rm "$TARGET_DIR"
elif [ -e "$TARGET_DIR" ]; then
  echo "Target path already exists and is not a symlink: $TARGET_DIR" >&2
  exit 1
fi

ln -s "$ROOT_DIR" "$TARGET_DIR"
echo "Installed symlink: $TARGET_DIR -> $ROOT_DIR"
