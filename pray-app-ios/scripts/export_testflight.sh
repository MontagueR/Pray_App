#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WORK_DIR="${WORK_DIR:-/tmp/pray-app-ios-archive}"
ARCHIVE_PATH="${ARCHIVE_PATH:-$WORK_DIR/build/PrayApp.xcarchive}"
EXPORT_PATH="${EXPORT_PATH:-$WORK_DIR/build/export}"
EXPORT_OPTIONS_PLIST_TEMPLATE="${EXPORT_OPTIONS_PLIST_TEMPLATE:-$ROOT_DIR/Config/ExportOptions-AppStore.plist}"
EXPORT_OPTIONS_PLIST="$WORK_DIR/build/ExportOptions-AppStore.plist"
APPLE_TEAM_ID="${APPLE_TEAM_ID:-}"

if [[ ! -d "$ARCHIVE_PATH" ]]; then
  echo "Archive not found at $ARCHIVE_PATH"
  exit 1
fi

if [[ -z "$APPLE_TEAM_ID" ]]; then
  echo "APPLE_TEAM_ID is required for export."
  echo "Example: APPLE_TEAM_ID=ABCDE12345 pray-app-ios/scripts/export_testflight.sh"
  exit 1
fi

mkdir -p "$(dirname "$EXPORT_OPTIONS_PLIST")"
sed "s/REPLACE_WITH_TEAM_ID/$APPLE_TEAM_ID/g" "$EXPORT_OPTIONS_PLIST_TEMPLATE" > "$EXPORT_OPTIONS_PLIST"

echo "Exporting archive for TestFlight..."
xcodebuild \
  -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportPath "$EXPORT_PATH" \
  -exportOptionsPlist "$EXPORT_OPTIONS_PLIST" \
  -allowProvisioningUpdates

echo "Export completed at: $EXPORT_PATH"
