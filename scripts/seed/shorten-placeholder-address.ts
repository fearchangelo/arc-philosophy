// One-off migration: shortens the address on every already-seeded Meeting
// item that still has the old, over-explanatory placeholder from
// seed-meetings.ts (now just "Address not recorded" - see that file's
// PLACEHOLDER_ADDRESS comment). Only ever touches an item whose address is
// an exact match for the OLD string below, so this can't affect a real
// address that happens to be short or unusual.
//   TABLE_NAME=... npx tsx scripts/seed/shorten-placeholder-address.ts
import { ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../../api/src/lib/dynamo.js";

const OLD_ADDRESS = "Address not recorded (imported from historical attendance data)";
const NEW_ADDRESS = "Address not recorded";

interface MeetingItem {
  PK: string;
  SK: string;
  address?: string;
}

async function main() {
  let updated = 0;
  let scanned = 0;
  let lastKey: Record<string, unknown> | undefined;

  do {
    const page = await ddb.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        FilterExpression: "address = :old",
        ExpressionAttributeValues: { ":old": OLD_ADDRESS },
        ExclusiveStartKey: lastKey,
      }),
    );
    const items = (page.Items ?? []) as MeetingItem[];
    scanned += items.length;

    for (const item of items) {
      await ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: item.PK, SK: item.SK },
          UpdateExpression: "SET address = :new",
          ConditionExpression: "address = :old",
          ExpressionAttributeValues: { ":new": NEW_ADDRESS, ":old": OLD_ADDRESS },
        }),
      );
      updated++;
    }

    lastKey = page.LastEvaluatedKey;
  } while (lastKey);

  console.log(`Scanned/matched ${scanned} item(s) with the old placeholder, shortened ${updated}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
