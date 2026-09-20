// One-off migration: initializes memberCount on every existing chapter's
// metadata AND directory copy (chapters/repo.ts's Chapter.memberCount),
// computed from a real Select: COUNT query against that chapter's MEMBER#
// rows - the same query listChapters() used to run on every single page
// load before this field existed. Chapters created going forward already
// get memberCount: 0 at creation and keep it in sync via
// joinChapter/leaveChapter's adjustMemberCount() - this only matters for
// chapters written before that change.
//   TABLE_NAME=... npx tsx scripts/seed/backfill-member-counts.ts
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../../api/src/lib/dynamo.js";
import { countMembers, listChapters } from "../../api/src/chapters/repo.js";

async function main() {
  const chapters = await listChapters();
  let updated = 0;
  let skipped = 0;

  for (const chapter of chapters) {
    // Already backfilled (or created after this migration shipped) -
    // rerunning this script should be a no-op for those, not a resync,
    // since a live count could have moved since this ran.
    if (chapter.memberCount !== undefined) {
      skipped++;
      continue;
    }

    const memberCount = await countMembers(chapter.id);
    await Promise.all([
      ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: `CHAPTER#${chapter.id}`, SK: "METADATA" },
          UpdateExpression: "SET memberCount = :n",
          ExpressionAttributeValues: { ":n": memberCount },
        }),
      ),
      ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: "CHAPTERS", SK: `CHAPTER#${chapter.id}` },
          UpdateExpression: "SET memberCount = :n",
          ExpressionAttributeValues: { ":n": memberCount },
        }),
      ),
    ]);
    console.log(`${chapter.name} (${chapter.city}): memberCount = ${memberCount}`);
    updated++;
  }

  console.log(`\nDone. ${updated} chapter(s) backfilled, ${skipped} already had memberCount.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
