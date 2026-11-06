// Looks up a city's coordinates via OpenStreetMap's Nominatim - free, no
// API key, which fits the low-cost constraint (docs/PLAN.md's Stack
// section) for something used only when an Admin creates/edits a chapter
// (a handful of calls a month, nowhere near Nominatim's usage-policy
// limits). Called server-side rather than from the browser both because
// Nominatim's policy requires a real identifying User-Agent (which
// `fetch` in a browser cannot set) and to keep this off the CSP allowlist
// the web app would otherwise need.
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "arc-philosophy/1.0 (https://app.practicalphilosophy.club)";

export interface GeocodeResult {
  lat: number;
  lng: number;
}

export async function geocodeCity(
  city: string,
  country: string,
): Promise<GeocodeResult | undefined> {
  const params = new URLSearchParams({
    q: `${city}, ${country}`,
    format: "json",
    limit: "1",
  });

  const response = await fetch(`${NOMINATIM_URL}?${params.toString()}`, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!response.ok) throw new Error(`Geocoding lookup failed: ${response.status}`);

  const results = (await response.json()) as Array<{ lat: string; lon: string }>;
  const first = results[0];
  if (!first) return undefined;

  return { lat: Number(first.lat), lng: Number(first.lon) };
}
