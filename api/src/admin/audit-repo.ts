import { monotonicFactory } from "ulid";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { AuditLogEntry } from "../types.js";

const ulid = monotonicFactory();

// PK=ADMIN#AUDIT, SK=<ulid> - one partition for the whole log. Fine at this
// product's scale (Admin/Leader actions, not every member action); revisit
// if per-chapter audit volume ever makes this partition hot.
function key(id: string) {
  return { PK: "ADMIN#AUDIT", SK: id };
}

export async function record(actorId: string, action: string, target: string): Promise<void> {
  const entry: AuditLogEntry = { id: ulid(), actorId, action, target, at: new Date().toISOString() };
  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: { ...entry, ...key(entry.id) } }));
}

export interface AuditPage {
  entries: AuditLogEntry[];
  nextCursor: string | undefined;
}

// Most-recent-first, since that's what an Admin reviewing the log wants.
export async function list(limit = 50, before?: string): Promise<AuditPage> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: before ? "PK = :pk AND SK < :before" : "PK = :pk",
      ExpressionAttributeValues: before
        ? { ":pk": "ADMIN#AUDIT", ":before": before }
        : { ":pk": "ADMIN#AUDIT" },
      ScanIndexForward: false,
      Limit: limit,
    }),
  );
  const entries = (result.Items ?? []) as AuditLogEntry[];
  return { entries, nextCursor: entries.at(-1)?.id };
}
