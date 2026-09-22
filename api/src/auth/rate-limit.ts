import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";

// A fixed-size sliding window: one item per request (PK=RATE_LIMIT#<key>,
// SK=REQ#<epoch-ms>#<rand>), counted via a range Query rather than a
// conditional UpdateItem counter - a couple of requests racing past the
// limit is an acceptable trade for not needing atomic increment/reset
// logic here. `ttl` (DynamoDB TTL attribute - see table.ts) cleans these
// up on its own; the Query's SK range makes correctness independent of
// exactly when TTL deletion actually runs.
const WINDOW_MS = 15 * 60 * 1000;
const TTL_BUFFER_SECONDS = 60 * 60;

// Returns true if `key` is still under `max` requests in the last 15
// minutes, and records this request. Returns false (and records nothing)
// once at the limit, so a caller that keeps retrying doesn't push its own
// window further out.
export async function checkRateLimit(key: string, max: number): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - WINDOW_MS;
  const pk = `RATE_LIMIT#${key}`;

  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND SK > :windowStart",
      ExpressionAttributeValues: {
        ":pk": pk,
        ":windowStart": `REQ#${windowStart}`,
      },
      Select: "COUNT",
    }),
  );

  if ((result.Count ?? 0) >= max) return false;

  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        PK: pk,
        SK: `REQ#${now}#${Math.random().toString(36).slice(2, 8)}`,
        ttl: Math.floor((now + WINDOW_MS) / 1000) + TTL_BUFFER_SECONDS,
      },
    }),
  );

  return true;
}
