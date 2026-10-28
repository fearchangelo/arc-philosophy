#!/usr/bin/env bash
# Builds the iOS app from the current web/ code and uploads it to App
# Store Connect, where it lands in TestFlight (mobile/README.md →
# Releasing). Submit it for App Store review from there.
#   npm run release:ios
set -euo pipefail
cd "$(dirname "$0")/.."

# ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH (the .p8) and APPLE_TEAM_ID -
# outside the repo, like the Android keys.
settings="${APP_STORE_SETTINGS:-$HOME/.appstore-keys/practical-philosophy.env}"
[ -f "$settings" ] || { echo "Missing App Store Connect settings: $settings (see mobile/README.md → Releasing)" >&2; exit 1; }
# shellcheck source=/dev/null
source "$settings"
for v in ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_PATH APPLE_TEAM_ID; do
  [ -n "${!v:-}" ] || { echo "$v is not set in $settings" >&2; exit 1; }
done

# The distribution certificate lives in its own keychain with its own
# password (mobile/README.md → Keys), so codesign never stops on a login
# keychain prompt. Unlock it for this run.
signing="${SIGNING_KEYCHAIN_SETTINGS:-$HOME/.appstore-keys/signing-keychain.env}"
if [ -f "$signing" ]; then
  # shellcheck source=/dev/null
  source "$signing"
  security unlock-keychain -p "$SIGNING_KEYCHAIN_PASSWORD" "$SIGNING_KEYCHAIN"
  security set-keychain-settings -t 3600 "$SIGNING_KEYCHAIN"
fi

auth=(
  -allowProvisioningUpdates
  -authenticationKeyPath "$ASC_KEY_PATH"
  -authenticationKeyID "$ASC_KEY_ID"
  -authenticationKeyIssuerID "$ASC_ISSUER_ID"
)
out="ios/App/build/release"
rm -rf "$out"
mkdir -p "$out"

npm run sync

# Every upload needs a higher build number; a timestamp always is. The
# user-facing version (MARKETING_VERSION) is still set by hand in Xcode.
# Release signs manually with the "Apple Distribution" certificate and the
# "Practical Philosophy App Store" profile (project.pbxproj) - automatic
# signing wants a development profile first, which needs a registered
# device the team doesn't have. Both must be in this Mac's keychain /
# profiles folder (mobile/README.md → Keys).
xcodebuild archive \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -archivePath "$out/App.xcarchive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" \
  CURRENT_PROJECT_VERSION="$(date +%Y%m%d%H%M)" \
  "${auth[@]}"

cat > "$out/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Apple Distribution</string>
  <key>provisioningProfiles</key>
  <dict>
    <key>club.practicalphilosophy.app</key><string>Practical Philosophy App Store</string>
  </dict>
</dict>
</plist>
PLIST

xcodebuild -exportArchive \
  -archivePath "$out/App.xcarchive" \
  -exportOptionsPlist "$out/ExportOptions.plist" \
  -exportPath "$out/export" \
  "${auth[@]}"
echo "Uploaded to App Store Connect - it shows up in TestFlight once Apple finishes processing it."
