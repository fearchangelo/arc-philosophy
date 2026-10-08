// Fixed initial lists per the product owner's request - "more values can
// be seeded later" (languages especially: the chapters seeded so far only
// actually use English and Spanish, but philosophy chapters are genuinely
// global, so the initial list covers the languages most likely to come up
// next rather than just what's in use today).
export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "ja", label: "Japanese" },
  { code: "zh", label: "Chinese" },
  { code: "de", label: "German" },
  { code: "pt", label: "Portuguese" },
];

// Every IANA timezone actually in use across the chapters seeded via
// scripts/seed/chapters-data.json - a real-world-grounded starting list,
// not an exhaustive one; add to it as chapters in new timezones come up.
const RAW_TIMEZONES = [
  "Africa/Cairo",
  "America/Argentina/Buenos_Aires",
  "America/Cancun",
  "America/Chicago",
  "America/Edmonton",
  "America/Los_Angeles",
  "America/Mexico_City",
  "America/Monterrey",
  "America/New_York",
  "America/Thunder_Bay",
  "America/Toronto",
  "America/Vancouver",
  "America/Winnipeg",
  "Asia/Bangkok",
  "Asia/Colombo",
  "Asia/Dubai",
  "Asia/Ho_Chi_Minh",
  "Asia/Kolkata",
  "Asia/Makassar",
  "Asia/Manila",
  "Asia/Qatar",
  "Asia/Riyadh",
  "Asia/Shanghai",
  "Asia/Singapore",
  "Asia/Taipei",
  "Asia/Tokyo",
  "Asia/Yerevan",
  "Atlantic/Reykjavik",
  "Australia/Brisbane",
  "Australia/Perth",
  "Australia/Sydney",
  "Europe/Berlin",
  "Europe/Bucharest",
  "Europe/Copenhagen",
  "Europe/Dublin",
  "Europe/Lisbon",
  "Europe/London",
  "Europe/Madrid",
  "Europe/Malta",
  "Europe/Paris",
  "Europe/Rome",
  "Europe/Stockholm",
  "Europe/Vilnius",
  "Europe/Warsaw",
  "Europe/Zurich",
];

function offsetMinutesFor(timeZone: string): number {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" })
    .formatToParts(new Date())
    .find((p) => p.type === "timeZoneName")?.value;
  const match = part?.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3] ?? 0));
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `GMT${sign}${hh}:${mm}`;
}

export interface TimezoneOption {
  value: string;
  label: string;
}

// Ordered by current UTC offset (the "normal" pattern most timezone
// pickers use - Google Calendar, Zoom, etc.) rather than by IANA zone
// name, which sorts by continent/city and reads as arbitrary to a user
// scanning for "the one 3 hours behind me". Labels show the offset and a
// friendly city name; the underlying value stays the full IANA string.
export const TIMEZONES: TimezoneOption[] = RAW_TIMEZONES.map((tz) => {
  const offsetMinutes = offsetMinutesFor(tz);
  const city = tz.split("/").pop()!.replace(/_/g, " ");
  return { value: tz, label: `(${formatOffset(offsetMinutes)}) ${city}`, offsetMinutes };
})
  .sort((a, b) => a.offsetMinutes - b.offsetMinutes || a.label.localeCompare(b.label))
  .map(({ value, label }) => ({ value, label }));
