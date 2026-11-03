export interface LatLng {
  lat: number;
  lng: number;
}

// navigator.geolocation.getCurrentPosition, but guaranteed to settle.
//
// Its own `timeout` option only starts once the user has allowed location
// access: while a permission prompt is open - or will never be shown -
// the browser calls neither callback. In the iOS app that was fatal: a
// WKWebView whose Info.plist had no location purpose string never
// answered, so Groups and Nearby meetings showed a spinner forever. This
// resolves null after `ms` whatever the reason (denied, unavailable,
// unanswered prompt), so callers always have something to render; the
// position, when it does arrive, is a nicer ordering, never a
// prerequisite.
export function currentPosition(ms = 6000): Promise<LatLng | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    const settle = (value: LatLng | null) => {
      clearTimeout(timer);
      resolve(value);
    };
    navigator.geolocation.getCurrentPosition(
      (pos) => settle({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => settle(null),
      { timeout: ms },
    );
  });
}
