// One-off seed script. Run after seed-chapters.ts (which produces
// chapter-name-to-id.json) with the same env vars:
//
//   TABLE_NAME=... npx tsx scripts/seed/seed-meetings.ts "/path/to/attendance.csv"
//
// Backfills historical meetings from a weekly attendance spreadsheet: one
// row per week (topic, date, then one attendance column per chapter).
// Each populated cell becomes a manual Meeting for that chapter+date, with
// the row's topic and a Leader-reported attendance count. Time/address
// aren't in the spreadsheet, so both get an explicit placeholder rather
// than a guess.
import { readFile } from "node:fs/promises";
import { createManualMeeting, reportAttendance } from "../../api/src/meetings/repo.js";
import { parseCsv, parseDate } from "./csv-utils.js";

const PLACEHOLDER_TIME = "19:00";
// Kept short deliberately - this is user-facing copy (PastMeetingsPanel.tsx
// renders it verbatim), not an internal log message, so it shouldn't read
// like one.
const PLACEHOLDER_ADDRESS = "Address not recorded";

async function main() {
  const csvPath = process.argv[2];
  if (!csvPath) throw new Error("Usage: seed-meetings.ts <path-to-csv>");

  const nameToIdRaw = await readFile(
    new URL("./chapter-name-to-id.json", import.meta.url),
    "utf-8",
  );
  const nameToId = JSON.parse(nameToIdRaw) as Record<string, string>;

  const csvText = await readFile(csvPath, "utf-8");
  const rows = parseCsv(csvText);
  const header = rows[0];
  const totalColIndex = header.indexOf("Total");
  if (totalColIndex === -1) throw new Error('Could not find the "Total" column in the CSV header');
  const chapterColumns = header.slice(2, totalColIndex).map((name, i) => ({ name, index: i + 2 }));

  const unmapped = new Set<string>();
  let meetingsCreated = 0;
  let meetingsAlreadyExisted = 0;
  let attendanceRecorded = 0;
  let rowsProcessed = 0;

  for (const row of rows.slice(1)) {
    const topic = row[0]?.trim();
    const dateRaw = row[1]?.trim();
    if (!topic && !dateRaw) continue; // blank/totals rows below the real data
    if (!dateRaw) continue;

    const date = parseDate(dateRaw);
    rowsProcessed++;

    await Promise.all(
      chapterColumns.map(async ({ name, index }) => {
        const cell = row[index]?.trim();
        if (!cell) return;
        const attendanceCount = Number(cell);
        if (!Number.isFinite(attendanceCount) || attendanceCount < 0) return;

        const chapterId = nameToId[name];
        if (!chapterId) {
          unmapped.add(name);
          return;
        }

        try {
          await createManualMeeting(chapterId, date, PLACEHOLDER_TIME, PLACEHOLDER_ADDRESS, topic || undefined);
          meetingsCreated++;
        } catch (err) {
          if (err instanceof Error && err.message.includes("already exists")) {
            meetingsAlreadyExisted++;
          } else {
            throw err;
          }
        }

        await reportAttendance(chapterId, date, { attendanceCount });
        attendanceRecorded++;
      }),
    );

    console.log(`${date} (${topic}): processed`);
  }

  console.log(
    `\nDone. ${rowsProcessed} weeks processed, ${meetingsCreated} meetings created, ` +
      `${meetingsAlreadyExisted} already existed (re-run), ${attendanceRecorded} attendance records written.`,
  );
  if (unmapped.size > 0) {
    console.warn(`\nWARNING - CSV columns with no matching chapter (skipped):`, [...unmapped]);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
