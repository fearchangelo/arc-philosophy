export type ClientPlatform = "android" | "ios" | "web";

// Which client made a request, from its Origin header - no app release
// needed, since the iOS/Android apps (mobile/, Capacitor) serve the same
// web bundle from their own fixed origins: capacitor://localhost on iOS,
// https://localhost on Android (Capacitor's defaults; mobile/capacitor.
// config.ts doesn't override them). Anything else - the website, or a
// dev server on localhost:<port> - is the web app.
export function clientPlatformOf(
  headers: Record<string, string | undefined> | undefined,
): ClientPlatform {
  const origin = headers?.origin ?? headers?.Origin ?? "";
  if (origin === "capacitor://localhost") return "ios";
  if (origin === "https://localhost" || origin === "http://localhost") return "android";
  return "web";
}
