import { Geolocation, type PermissionStatus } from "@capacitor/geolocation";
import { isNativeApp } from "./platform";

export interface LatLng {
  lat: number;
  lng: number;
}

const TIMEOUT_MS = 6000;

// The phone's/browser's current position, or null - guaranteed to settle.
//
// In the iOS/Android app this goes through Capacitor's Geolocation plugin,
// so the permission prompt is the system's own ("Practical Philosophy"
// would like to use your location, with Info.plist's purpose string) -
// the web view's prompt instead names the page origin, which in the app
// is "localhost". The prompt itself is given as long as the user needs;
// only the position fix is time-boxed.
//
// In a browser it's navigator.geolocation, whose own `timeout` option
// only starts once location access is allowed: while a permission prompt
// is open (or will never be shown) the browser calls neither callback.
// That was fatal in the app before it used the plugin - a WKWebView with
// no location purpose string never answered, so Groups and Nearby
// meetings showed a spinner forever - hence the hard timeout here. The
// position, when it does arrive, is a nicer ordering, never a
// prerequisite.
export async function currentPosition(): Promise<LatLng | null> {
  try {
    return isNativeApp ? await nativePosition() : await browserPosition();
  } catch {
    return null;
  }
}

// Android 12+ offers Precise or Approximate in its prompt. Approximate
// grants coarseLocation only, leaving `location` (which needs both) not
// granted - and a city-level position is all these lists need, so either
// counts. On iOS the two always match.
function canLocate(perms: PermissionStatus): boolean {
  return perms.location === "granted" || perms.coarseLocation === "granted";
}

async function nativePosition(): Promise<LatLng | null> {
  let perms = await Geolocation.checkPermissions();
  if (!canLocate(perms) && perms.location !== "denied") {
    perms = await Geolocation.requestPermissions({ permissions: ["location"] });
  }
  if (!canLocate(perms)) return null;
  const pos = await Geolocation.getCurrentPosition({ timeout: TIMEOUT_MS });
  return { lat: pos.coords.latitude, lng: pos.coords.longitude };
}

function browserPosition(): Promise<LatLng | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), TIMEOUT_MS);
    const settle = (value: LatLng | null) => {
      clearTimeout(timer);
      resolve(value);
    };
    navigator.geolocation.getCurrentPosition(
      (pos) => settle({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => settle(null),
      { timeout: TIMEOUT_MS },
    );
  });
}
