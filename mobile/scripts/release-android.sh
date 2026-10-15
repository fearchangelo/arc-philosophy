#!/usr/bin/env bash
# Builds the Android app from the current web/ code and uploads it to
# Play's internal testing track (mobile/README.md → Releasing). Promote it
# to production in Play Console once it's been checked on a phone.
#   npm run release:android                       # normal release
#   RELEASE_STATUS=draft npm run release:android  # until the app's first release is live
set -euo pipefail
cd "$(dirname "$0")/.."

creds="${PLAY_SERVICE_ACCOUNT:-$HOME/.android-keys/play-publisher.json}"
upload_key="${UPLOAD_KEY_PROPERTIES:-$HOME/.android-keys/practical-philosophy-upload.properties}"
[ -f "$creds" ] || { echo "Missing Play service account key: $creds (see mobile/README.md → Releasing)" >&2; exit 1; }
[ -f "$upload_key" ] || { echo "Missing upload key settings: $upload_key" >&2; exit 1; }

# Gradle 8.14 needs Java 17-24 - use this Mac's JDK 21 unless one is set.
if [ -z "${JAVA_HOME:-}" ]; then
  jdk=$(ls -d "$HOME"/.jdks/jdk-21* 2>/dev/null | head -1)
  [ -n "$jdk" ] && export JAVA_HOME="$jdk"
fi

npm run sync
cd android
./gradlew publishReleaseBundle
echo "Uploaded to Play's internal testing track - promote it in Play Console when ready."
