// Minimal RFC4180-ish CSV line splitter - handles quoted fields with
// embedded commas (e.g. "San Francisco, California"), which is all this
// particular export needs (no escaped quotes within fields).
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line === "") {
      rows.push([]);
      continue;
    }
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"') inQuotes = false;
        else cur += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        cells.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur);
    rows.push(cells);
  }
  return rows;
}

const MONTHS: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

// "Jan 1st, 2026" / "September 16th, 2026" -> "2026-01-01" / "2026-09-16".
export function parseDate(raw: string): string {
  const match = /([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(raw.trim());
  if (!match) throw new Error(`Could not parse date: "${raw}"`);
  const [, monthName, day, year] = match;
  const month = MONTHS[monthName.toLowerCase()];
  if (!month) throw new Error(`Unknown month in date: "${raw}"`);
  return `${year}-${month}-${day.padStart(2, "0")}`;
}
