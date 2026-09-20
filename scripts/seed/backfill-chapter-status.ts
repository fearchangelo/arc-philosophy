// One-off migration: sets status = "active" on every existing chapter's
// metadata AND directory copy (chapters/repo.ts's Chapter.status) - a new
// field, so any chapter created before it existed has neither copy set.
// Chapters created going forward already get status: "active" at creation
// (an Admin can then mark one "inactive" via EditChapter.tsx).
//   TABLE_NAME=... npx tsx scripts/seed/backfill-chapter-status.ts
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../../api/src/lib/dynamo.js";
import { listChapters } from "../../api/src/chapters/repo.js";

async function main() {
  const chapters = await listChapters();
  let updated = 0;
  let skipped = 0;

  for (const chapter of chapters) {
    if (chapter.status !== undefined) {
      skipped++;
      continue;
    }

    await Promise.all([
      ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: `CHAPTER#${chapter.id}`, SK: "METADATA" },
          UpdateExpression: "SET #status = :status",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":status": "active" },
        }),
      ),
      ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: "CHAPTERS", SK: `CHAPTER#${chapter.id}` },
          UpdateExpression: "SET #status = :status",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":status": "active" },
        }),
      ),
    ]);
    console.log(`${chapter.name}: status = active`);
    updated++;
  }

  console.log(`\nDone. ${updated} chapter(s) backfilled, ${skipped} already had a status.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
