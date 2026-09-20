// One-off migration: backfills GSI2PK/GSI2SK onto every existing
// Membership item, for chapters/membership-repo.ts's new listLeaderships()
// (GSI2 added in infra/lib/constructs/table.ts). Items created going
// forward already get these attributes from joinChapter() - this only
// matters for membership rows written before that change.
//   TABLE_NAME=... npx tsx scripts/seed/backfill-membership-gsi2.ts
import { ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../../api/src/lib/dynamo.js";

interface MembershipItem {
  PK: string;
  SK: string;
  chapterId: string;
  userId: string;
  GSI2PK?: string;
}

async function main() {
  let updated = 0;
  let scanned = 0;
  let lastKey: Record<string, unknown> | undefined;

  do {
    const page = await ddb.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        FilterExpression: "begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":prefix": "MEMBER#" },
        ExclusiveStartKey: lastKey,
      }),
    );
    const items = (page.Items ?? []) as MembershipItem[];
    scanned += items.length;

    for (const item of items) {
      if (item.GSI2PK) continue; // already backfilled or newly created
      await ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: item.PK, SK: item.SK },
          UpdateExpression: "SET GSI2PK = :pk, GSI2SK = :sk",
          ExpressionAttributeValues: {
            ":pk": `MEMBER#${item.userId}`,
            ":sk": `CHAPTER#${item.chapterId}`,
          },
        }),
      );
      updated++;
    }

    lastKey = page.LastEvaluatedKey;
  } while (lastKey);

  console.log(`Scanned ${scanned} membership item(s), backfilled ${updated}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
