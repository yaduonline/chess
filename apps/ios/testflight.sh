#!/bin/sh
# Build the app and upload it to App Store Connect, where it appears under
# TestFlight. Needs a Mac with Xcode signed in to the LLC's Apple account
# and the app record made in App Store Connect. The build number is the
# commit count, so every new commit on main can be uploaded once.
set -eu
cd "$(dirname "$0")"
if [ -n "$(git status --porcelain -- . ../../web)" ]; then echo "Commit or stash your changes first." >&2; exit 1; fi
BUILD=$(git rev-list --count HEAD)
OUT=$(mktemp -d)
echo "Building Guava Chess build $BUILD in $OUT"
xcodebuild -project GuavaChess.xcodeproj -scheme GuavaChess -destination 'generic/platform=iOS' \
  -archivePath "$OUT/GuavaChess.xcarchive" -allowProvisioningUpdates CURRENT_PROJECT_VERSION="$BUILD" -quiet archive
xcodebuild -exportArchive -archivePath "$OUT/GuavaChess.xcarchive" -exportOptionsPlist ExportOptions.plist \
  -exportPath "$OUT/export" -allowProvisioningUpdates
echo "Uploaded build $BUILD. Apple takes a few minutes to process it."
