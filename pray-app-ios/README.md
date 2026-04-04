# Pray iOS

Native SwiftUI iPhone client for the Pray backend.

## What is included

- Sign up and login with MFA
- Prayer feed and prayer actions
- Prayer creation
- Notification preference editing
- Attachment upload flow for images and PDFs

## Open in Xcode

1. Open [`PrayApp.xcodeproj`](./PrayApp.xcodeproj).
2. Select the `PrayApp` target.
3. Set your Apple Developer team in Signing & Capabilities.
4. If needed, update the bundle identifier and build metadata from [`Config/Shared.xcconfig`](./Config/Shared.xcconfig), [`Config/Debug.xcconfig`](./Config/Debug.xcconfig), and [`Config/Release.xcconfig`](./Config/Release.xcconfig).

## Backend configuration

The app reads its default API base URL from `Info.plist` build settings:

- `PRAY_API_BASE_URL`
- `PRAY_APP_ENVIRONMENT`

Current defaults still point to the live HTTP backend at `http://18.116.62.251`.
For TestFlight or App Store distribution, switch this to the production HTTPS domain first.

## Versioning

Shared app version settings live in [`Config/Shared.xcconfig`](./Config/Shared.xcconfig):

- `MARKETING_VERSION`
- `CURRENT_PROJECT_VERSION`
- `PRAY_DISPLAY_NAME`

## Local build

```bash
xcodebuild -project 'pray-app-ios/PrayApp.xcodeproj' -scheme PrayApp -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/PrayAppDerived CODE_SIGNING_ALLOWED=NO build
xcodebuild -project 'pray-app-ios/PrayApp.xcodeproj' -scheme PrayApp -configuration Release -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/PrayAppReleaseDerived CODE_SIGNING_ALLOWED=NO build
```

## Archive and export

Once signing and HTTPS are ready:

```bash
chmod +x pray-app-ios/scripts/archive.sh pray-app-ios/scripts/export_testflight.sh
APPLE_TEAM_ID=YOURTEAMID pray-app-ios/scripts/archive.sh
APPLE_TEAM_ID=YOURTEAMID pray-app-ios/scripts/export_testflight.sh
```

The scripts now create and use a clean temporary workspace at `/tmp/pray-app-ios-archive` before archiving. This avoids the macOS Desktop file-provider metadata that can break codesigning in the original workspace folder.

You no longer need to edit [`Config/ExportOptions-AppStore.plist`](./Config/ExportOptions-AppStore.plist) by hand. The export script injects `APPLE_TEAM_ID` into a temporary copy automatically.

Useful overrides:

```bash
WORK_DIR=/tmp/custom-pray-ios APPLE_TEAM_ID=YOURTEAMID pray-app-ios/scripts/archive.sh
WORK_DIR=/tmp/custom-pray-ios APPLE_TEAM_ID=YOURTEAMID pray-app-ios/scripts/export_testflight.sh
```

## Before TestFlight

- Enable HTTPS on the backend domain
- Add final app icons and reconnect the asset catalog once you have production artwork
- Set the Apple Developer team
- Increment version and build numbers
- Test on a physical iPhone
- Archive from Xcode Organizer and upload to App Store Connect
