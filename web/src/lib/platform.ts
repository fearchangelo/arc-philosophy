import { Capacitor } from "@capacitor/core";
import { config } from "./config";

// Whether this bundle is running inside the iOS/Android app (mobile/,
// Capacitor) rather than a browser - the one place the web app branches on
// it. Kept dependency-free (no api/auth imports) so auth.ts can use it.
export const isNativeApp = Capacitor.isNativePlatform();
export const nativePlatform = Capacitor.getPlatform() as "ios" | "android" | "web";

// Where Google sign-in hands control back to the app: its own URL scheme
// (mobile/capacitor.config.ts's appId), registered with Cognito as a
// callback/logout URL in infra/lib/philosophy-stack.ts.
export const NATIVE_CALLBACK_URL = "club.practicalphilosophy.app://callback";

const DEFAULT_WEB_URL = "https://d111111abcdef8.cloudfront.net";

// A link to this path meant for someone else (Share, Invite Friends): the
// public site in the app (whose own origin is app-local, e.g.
// capacitor://localhost), the current origin in a browser.
export function publicUrl(path: string): string {
  const base = isNativeApp ? (config.webUrl ?? DEFAULT_WEB_URL) : window.location.origin;
  return `${base}${path}`;
}

// Written into the app bundle's config.js by mobile/scripts/write-config.mjs:
// Android push needs a Firebase config file baked into the build, and asking
// for a push token without one can crash the app - so it's only attempted
// when that build actually has it.
declare global {
  interface Window {
    PHILOSOPHY_NATIVE?: { androidPush?: boolean };
  }
}

export function pushAvailable(): boolean {
  if (!isNativeApp) return false;
  if (nativePlatform === "android") return Boolean(window.PHILOSOPHY_NATIVE?.androidPush);
  return true;
}
