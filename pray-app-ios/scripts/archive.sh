#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WORK_DIR="${WORK_DIR:-/tmp/pray-app-ios-archive}"
PROJECT_PATH="$WORK_DIR/PrayApp.xcodeproj"
SCHEME="PrayApp"
ARCHIVE_PATH="${ARCHIVE_PATH:-$WORK_DIR/build/PrayApp.xcarchive}"
DERIVED_DATA_PATH="${DERIVED_DATA_PATH:-$WORK_DIR/build/DerivedData}"
APPLE_TEAM_ID="${APPLE_TEAM_ID:-}"

if [[ -z "$APPLE_TEAM_ID" ]]; then
  echo "APPLE_TEAM_ID is required for archiving."
  echo "Example: APPLE_TEAM_ID=ABCDE12345 pray-app-ios/scripts/archive.sh"
  exit 1
fi

echo "Preparing clean archive workspace at: $WORK_DIR"
rm -rf "$WORK_DIR"
cp -R "$ROOT_DIR" "$WORK_DIR"
rm -rf "$WORK_DIR/build"
xattr -cr "$WORK_DIR"

echo "Archiving Pray iOS..."
COPYFILE_DISABLE=1 xcodebuild \
  -project "$PROJECT_PATH" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" \
  -derivedDataPath "$DERIVED_DATA_PATH" \
  -archivePath "$ARCHIVE_PATH" \
  -allowProvisioningUpdates \
  archive

echo "Archive created at: $ARCHIVE_PATH"
