#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT_PATH="$ROOT_DIR/PrayApp.xcodeproj"
SCHEME="PrayApp"
ARCHIVE_PATH="${ARCHIVE_PATH:-$ROOT_DIR/build/PrayApp.xcarchive}"

echo "Archiving Pray iOS..."
xcodebuild \
  -project "$PROJECT_PATH" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE_PATH" \
  archive

echo "Archive created at: $ARCHIVE_PATH"
