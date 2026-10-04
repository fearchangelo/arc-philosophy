import type { CapacitorConfig } from "@capacitor/cli";

// The iOS and Android apps are the web app (web/) running in a native
// shell - one codebase, so all three behave the same. `npm run build`
// here builds web/dist and adds the deployed config.js to it (see
// scripts/write-config.mjs); `cap sync` copies that into ios/ and android/.
//
// appId is the iOS bundle ID and Android package name, and doubles as the
// app's URL scheme for Google sign-in's return trip
// (club.practicalphilosophy.app://callback - registered with Cognito in
// infra/lib/philosophy-stack.ts, handled in web/src/lib/native.ts). It
// can't change once the app is in a store.
const config: CapacitorConfig = {
  appId: "club.practicalphilosophy.app",
  appName: "Practical Philosophy",
  webDir: "../web/dist",
  ios: {
    contentInset: "automatic",
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
