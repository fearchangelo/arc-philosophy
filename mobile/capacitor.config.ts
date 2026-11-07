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
    // The page handles the status bar and home indicator itself, as on
    // Android (index.html's viewport-fit=cover, index.css's --inset-*).
    // "automatic" had the web view inset itself instead, which let content
    // scroll through the gap above the top bar and left a band under the
    // tab bar at the end of a page.
    contentInset: "never",
    // Shows when a scroll bounces past the page's end. Unset, it is
    // black in dark mode, against the app's white bars.
    backgroundColor: "#ffffff",
  },
  plugins: {
    // index.html opts the apps into viewport-fit=cover, so the page draws
    // under the system bars; on Android the hint avoids a layout jump
    // before Capacitor reads that tag. LIGHT = dark status-bar icons,
    // since the app's top and bottom bars are white even when the phone
    // is in dark mode.
    SystemBars: {
      initialViewportFitValueHint: "cover",
      style: "LIGHT",
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
