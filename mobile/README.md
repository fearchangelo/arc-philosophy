# Practical Philosophy — iOS and Android apps

Both apps are the web app (`web/`) running in a native shell (Capacitor 8),
so iOS, Android and the website share one codebase and behave the same.
The native parts are small and live in `web/src/lib/native.ts` and
`web/src/lib/platform.ts`:

| Feature            | How                                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google sign-in     | Opens in the system browser (Google blocks sign-in inside apps) and returns through the app's URL scheme, `club.practicalphilosophy.app://callback` |
| Email sign-in      | Same as the website                                                                                                                                 |
| Push notifications | Every in-app notification is also pushed to the user's phones (`api/src/push/`). Tapping one opens what it's about.                                 |
| Add to calendar    | The phone's own "new event" screen, pre-filled (the website downloads an `.ics` file instead)                                                       |
| Share              | The native share sheet                                                                                                                              |

The app ID `club.practicalphilosophy.app` is the iOS bundle ID and Android
package name. It can't change once the app is in a store.

## Day-to-day

```sh
cd mobile
npm run sync      # build web/, add the live config.js, copy into ios/ and android/
npm run ios       # sync, then open the project in Xcode
npm run android   # sync, then open the project in Android Studio
```

Run `npm run sync` after any web change you want in the apps. The bundle
uses the deployed site's settings (API, Cognito), so deploy backend
changes first.

## One-time setup on this Mac

- **Xcode** from the App Store (the full app, not just the command-line
  tools), then `sudo xcode-select -s /Applications/Xcode.app` and open it
  once to accept the licence.
- **Android Studio** from developer.android.com. It installs the Android
  SDK and the Java version Gradle needs (the system Java 26 is too new).

## Accounts and keys (only you can create these)

1. **Apple Developer Program** ($99/year), ideally as an organisation.
2. **Google Play Console** ($25 once).
3. **iOS signing and push:** in Xcode, open `ios/App/App.xcodeproj`, then
   App target → Signing & Capabilities: pick your team, then
   **+ Capability → Push Notifications**.
4. **APNs key** (iOS push): developer.apple.com → Keys → **+**, enable
   Apple Push Notifications service, and download the `.p8` file. Note the
   Key ID and your Team ID.
5. **Firebase project** (Android push): console.firebase.google.com → add
   an Android app with package `club.practicalphilosophy.app`.
   - Download `google-services.json` into `mobile/android/app/`. Until
     it's there, the Android app skips push rather than crashing.
   - Project settings → Service accounts → **Generate new private key**.
6. **Give the backend the push keys:** AWS Console → Secrets Manager →
   `philosophy/push-credentials` (ca-central-1) → Edit secret value:

   ```json
   {
     "apns": {
       "keyId": "<Key ID>",
       "teamId": "<Team ID>",
       "bundleId": "club.practicalphilosophy.app",
       "privateKey": "<contents of the .p8 file>",
       "production": true
     },
     "fcm": {
       "projectId": "<project_id from the service-account JSON>",
       "clientEmail": "<client_email>",
       "privateKey": "<private_key>"
     }
   }
   ```

   Push works within about 5 minutes; no deploy is needed. Builds run
   straight from Xcode use Apple's sandbox, which the backend falls back
   to automatically.

## Releasing

- **iOS:** Xcode → Product → Archive → Distribute App → App Store
  Connect, then TestFlight for testers and App Store review.
- **Android:** `npm run sync`, then in `android/`:
  `./gradlew bundleRelease` → `app/build/outputs/bundle/release/app-release.aab`.
  Upload that to Play Console, starting with internal testing. Gradle
  8.14 needs Java 17–24 (this Mac uses `~/.jdks/jdk-21…` as `JAVA_HOME`;
  the SDK is in `~/Library/Android/sdk`).
  - Release builds are signed with the Play **upload key**,
    `~/.android-keys/practical-philosophy-upload.jks`, whose passwords are
    in `practical-philosophy-upload.properties` beside it (override the
    path with `UPLOAD_KEY_PROPERTIES`). Neither is in the repo: back both
    up somewhere safe. Play App Signing holds the real app-signing key, so
    a lost upload key can be reset through Play support, but it's slow.
- Both stores need screenshots, a description and a privacy policy URL.
- Bump the version in Xcode (Version/Build) and in
  `android/app/build.gradle` (`versionName`/`versionCode`) together, and
  ship both stores at the same time.

## Later

- **Universal links / app links**, so shared `https://…/chapters/…` links
  open the app: needs the Apple Team ID and the Android signing
  certificate's SHA-256, served as `/.well-known/apple-app-site-association`
  and `/.well-known/assetlinks.json` on the website. The app already
  routes these links (`native.ts`) once they arrive.
