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

One command per store. Each builds the apps from the current `web/` code,
signs them, and uploads to the stores' **testing** tracks - never straight
to production. Check the build on a phone, then promote it by hand.

```sh
npm run release:android   # → Play internal testing, then promote in Play Console
npm run release:ios       # → TestFlight, then submit for review in App Store Connect
```

Build numbers are automatic: Android's `versionCode` is one more than the
highest on Play (Gradle Play Publisher's AUTO), and iOS's build number is a
timestamp. The **user-facing version** is still yours to bump, in both
places together: `versionName` in `android/app/build.gradle` and Version
(`MARKETING_VERSION`) in Xcode. Ship both stores at the same time.

Until the Android app's first release is live, Play only accepts drafts:
`RELEASE_STATUS=draft npm run release:android`, then roll it out in Play
Console.

### Keys (one-time, kept outside the repo - back them up)

- **Play upload key** - `~/.android-keys/practical-philosophy-upload.jks`,
  passwords in `practical-philosophy-upload.properties` beside it
  (override with `UPLOAD_KEY_PROPERTIES`). Play App Signing holds the real
  app-signing key, so a lost upload key can be reset through Play support,
  but it's slow.
- **Play service account** - `~/.android-keys/play-publisher.json`
  (override with `PLAY_SERVICE_ACCOUNT`):
  1. Google Cloud Console → a project → enable the **Google Play Android
     Developer API**.
  2. IAM & Admin → Service Accounts → create one (no roles needed) →
     Keys → Add key → JSON. Save it as the path above.
  3. Play Console → Users and permissions → Invite new users → the
     service account's email → app permissions for Practical Philosophy:
     **Release to testing tracks** (and **Release to production** if it
     should ever promote).
- **App Store Connect API key** - `~/.appstore-keys/practical-philosophy.env`
  (override with `APP_STORE_SETTINGS`):
  1. App Store Connect → Users and Access → Integrations → App Store
     Connect API → generate a key with the **App Manager** role.
  2. Download the `.p8` (only offered once) into `~/.appstore-keys/`.
  3. Write the settings file:
     ```sh
     ASC_KEY_ID=ABC123DEFG
     ASC_ISSUER_ID=00000000-0000-0000-0000-000000000000
     ASC_KEY_PATH=$HOME/.appstore-keys/AuthKey_ABC123DEFG.p8
     APPLE_TEAM_ID=XXXXXXXXXX   # developer.apple.com → Membership
     ```
- **iOS distribution signing** - Release builds sign manually (the team
  has no registered devices, so Xcode's automatic signing can't make the
  development profile it wants first): the **Apple Distribution**
  certificate plus the **Practical Philosophy App Store** provisioning
  profile, both named in `project.pbxproj`'s Release config.
  - The certificate's key is `~/.appstore-keys/distribution.p12` (password
    in `distribution.p12.pass`). It's imported into a keychain of its own,
    `practical-philosophy-signing.keychain-db`, whose password is in
    `~/.appstore-keys/signing-keychain.env`; the release script unlocks it,
    so codesign never waits on a login-keychain prompt.
  - The profile is created through the App Store Connect API (type
    `IOS_APP_STORE`) and copied into
    `~/Library/Developer/Xcode/UserData/Provisioning Profiles/`. It
    expires with the certificate, after a year.

### Tooling

- Android: Gradle 8.14 needs Java 17–24 - the script uses `~/.jdks/jdk-21…`
  unless `JAVA_HOME` is set. The SDK is in `~/Library/Android/sdk`.
- iOS: full Xcode, set up once with `sudo xcodebuild -runFirstLaunch`
  (the command-line build fails until then).
- Both stores also need screenshots, a description and a privacy policy
  URL - set once in each console, not by these scripts.

## Later

- **Universal links / app links**, so shared `https://…/chapters/…` links
  open the app: needs the Apple Team ID and the Android signing
  certificate's SHA-256, served as `/.well-known/apple-app-site-association`
  and `/.well-known/assetlinks.json` on the website. The app already
  routes these links (`native.ts`) once they arrive.
