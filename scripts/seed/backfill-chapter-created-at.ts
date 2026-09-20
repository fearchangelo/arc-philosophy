// One-off migration: copies createdAt from each chapter's metadata item
// onto its directory copy (chapters/repo.ts's key-shape note) - a real
// bug, not just a missing-data nicety: ChapterSummary only started
// including createdAt when the Chapters directory's Creation Date sort
// was added, and createChapter/updateChapter only ever write the fields
// current at write time, so every chapter created before that (i.e. all
// of them) has createdAt on its metadata item but not its directory one.
// Sorting by Creation Date crashed the whole page as a result
// (`undefined.localeCompare` in ChapterDirectory.tsx).
//   TABLE_NAME=... npx tsx scripts/seed/backfill-chapter-created-at.ts
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../../api/src/lib/dynamo.js";
import { getChapter, listChapters } from "../../api/src/chapters/repo.js";

async function main() {
  const chapters = await listChapters();
  let updated = 0;
  let skipped = 0;

  for (const chapter of chapters) {
    if (chapter.createdAt !== undefined) {
      skipped++;
      continue;
    }

    const full = await getChapter(chapter.id);
    if (!full) {
      console.warn(`${chapter.name}: no metadata item found - skipping`);
      continue;
    }

    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: "CHAPTERS", SK: `CHAPTER#${chapter.id}` },
        UpdateExpression: "SET createdAt = :createdAt",
        ExpressionAttributeValues: { ":createdAt": full.createdAt },
      }),
    );
    console.log(`${chapter.name}: createdAt = ${full.createdAt}`);
    updated++;
  }

  console.log(`\nDone. ${updated} chapter(s) backfilled, ${skipped} already had createdAt.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
