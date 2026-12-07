// One-off migration: generates the per-chapter Open Graph HTML snapshot
// (api/src/chapters/og-snapshot.ts) for every chapter that existed before
// that feature shipped - going forward, every chapter create/edit
// regenerates its own snapshot automatically, but nothing else triggers it
// for chapters nobody edits again.
// Also rewrites each chapter's upcoming meetings' snapshots, so a template
// change (e.g. 2026-12's dropping the address) reaches every shared link.
//   TABLE_NAME=... WEB_BUCKET_NAME=... WEB_URL=... npx tsx scripts/seed/backfill-og-snapshots.ts
import { listChapters, getChapter } from "../../api/src/chapters/repo.js";
import { publishChapterOgSnapshot } from "../../api/src/chapters/og-snapshot.js";
import { publishMeetingOgSnapshots } from "../../api/src/meetings/og-snapshot.js";

async function main() {
  const summaries = await listChapters();
  let updated = 0;

  for (const summary of summaries) {
    const chapter = await getChapter(summary.id);
    if (!chapter) {
      console.warn(`${summary.name}: no metadata item found - skipping`);
      continue;
    }
    await publishChapterOgSnapshot(chapter);
    await publishMeetingOgSnapshots(chapter);
    console.log(`${chapter.name}: snapshots published`);
    updated++;
  }

  console.log(`\nDone. ${updated} chapter(s) snapshotted.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
