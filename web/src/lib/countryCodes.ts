// A curated (not exhaustive) list of countries for the phone sign-in
// picker - covers every country already in scripts/seed/chapters-data.json
// plus the other most-populous/most-common ones, rather than all ~240
// ISO 3166 entries (many of which share a single dial code, e.g. +1 across
// a dozen Caribbean nations, adding picker noise for negligible value at
// this product's current scale). Add to this list as new chapters need it.
export interface CountryCode {
  iso2: string;
  name: string;
  dialCode: string;
}

export const COUNTRY_CODES: CountryCode[] = [
  { iso2: "US", name: "United States", dialCode: "+1" },
  { iso2: "CA", name: "Canada", dialCode: "+1" },
  { iso2: "MX", name: "Mexico", dialCode: "+52" },
  { iso2: "AR", name: "Argentina", dialCode: "+54" },
  { iso2: "BR", name: "Brazil", dialCode: "+55" },
  { iso2: "CL", name: "Chile", dialCode: "+56" },
  { iso2: "CO", name: "Colombia", dialCode: "+57" },
  { iso2: "PE", name: "Peru", dialCode: "+51" },
  { iso2: "GB", name: "United Kingdom", dialCode: "+44" },
  { iso2: "IE", name: "Ireland", dialCode: "+353" },
  { iso2: "FR", name: "France", dialCode: "+33" },
  { iso2: "DE", name: "Germany", dialCode: "+49" },
  { iso2: "ES", name: "Spain", dialCode: "+34" },
  { iso2: "PT", name: "Portugal", dialCode: "+351" },
  { iso2: "IT", name: "Italy", dialCode: "+39" },
  { iso2: "NL", name: "Netherlands", dialCode: "+31" },
  { iso2: "BE", name: "Belgium", dialCode: "+32" },
  { iso2: "CH", name: "Switzerland", dialCode: "+41" },
  { iso2: "AT", name: "Austria", dialCode: "+43" },
  { iso2: "DK", name: "Denmark", dialCode: "+45" },
  { iso2: "SE", name: "Sweden", dialCode: "+46" },
  { iso2: "NO", name: "Norway", dialCode: "+47" },
  { iso2: "FI", name: "Finland", dialCode: "+358" },
  { iso2: "IS", name: "Iceland", dialCode: "+354" },
  { iso2: "PL", name: "Poland", dialCode: "+48" },
  { iso2: "RO", name: "Romania", dialCode: "+40" },
  { iso2: "LT", name: "Lithuania", dialCode: "+370" },
  { iso2: "MT", name: "Malta", dialCode: "+356" },
  { iso2: "GR", name: "Greece", dialCode: "+30" },
  { iso2: "TR", name: "Turkey", dialCode: "+90" },
  { iso2: "RU", name: "Russia", dialCode: "+7" },
  { iso2: "UA", name: "Ukraine", dialCode: "+380" },
  { iso2: "AM", name: "Armenia", dialCode: "+374" },
  { iso2: "EG", name: "Egypt", dialCode: "+20" },
  { iso2: "ZA", name: "South Africa", dialCode: "+27" },
  { iso2: "NG", name: "Nigeria", dialCode: "+234" },
  { iso2: "KE", name: "Kenya", dialCode: "+254" },
  { iso2: "AE", name: "United Arab Emirates", dialCode: "+971" },
  { iso2: "SA", name: "Saudi Arabia", dialCode: "+966" },
  { iso2: "QA", name: "Qatar", dialCode: "+974" },
  { iso2: "IL", name: "Israel", dialCode: "+972" },
  { iso2: "IN", name: "India", dialCode: "+91" },
  { iso2: "LK", name: "Sri Lanka", dialCode: "+94" },
  { iso2: "PK", name: "Pakistan", dialCode: "+92" },
  { iso2: "CN", name: "China", dialCode: "+86" },
  { iso2: "TW", name: "Taiwan", dialCode: "+886" },
  { iso2: "HK", name: "Hong Kong", dialCode: "+852" },
  { iso2: "JP", name: "Japan", dialCode: "+81" },
  { iso2: "KR", name: "South Korea", dialCode: "+82" },
  { iso2: "PH", name: "Philippines", dialCode: "+63" },
  { iso2: "VN", name: "Vietnam", dialCode: "+84" },
  { iso2: "TH", name: "Thailand", dialCode: "+66" },
  { iso2: "SG", name: "Singapore", dialCode: "+65" },
  { iso2: "MY", name: "Malaysia", dialCode: "+60" },
  { iso2: "ID", name: "Indonesia", dialCode: "+62" },
  { iso2: "AU", name: "Australia", dialCode: "+61" },
  { iso2: "NZ", name: "New Zealand", dialCode: "+64" },
].sort((a, b) => a.name.localeCompare(b.name));

// Regional-indicator flag emoji from an ISO 3166-1 alpha-2 code - Unicode
// maps each letter A-Z to a "regional indicator symbol" codepoint offset
// from U+1F1E6, so pairing two of them renders as that country's flag in
// any emoji-capable font, with no per-country image asset needed.
export function flagEmoji(iso2: string): string {
  return [...iso2.toUpperCase()].map((c) => String.fromCodePoint(127397 + c.charCodeAt(0))).join("");
}

// Chapter.country is a plain name (e.g. "Canada"), not an ISO2 code, so the
// Chapters directory (which wants a flag) looks it up here instead of
// storing a redundant code on every chapter. Returns "" (not undefined,
// so callers can render it directly with no fallback logic) for a country
// name not in COUNTRY_CODES - meaning add it there too, not just here.
export function flagForCountryName(name: string): string {
  const match = COUNTRY_CODES.find((c) => c.name === name);
  return match ? flagEmoji(match.iso2) : "";
}

export const DEFAULT_COUNTRY_ISO2 = "US";
