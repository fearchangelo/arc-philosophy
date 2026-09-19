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
export const TIMEZONES = [
  "Africa/Cairo",
  "America/Argentina/Buenos_Aires",
  "America/Cancun",
  "America/Chicago",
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
