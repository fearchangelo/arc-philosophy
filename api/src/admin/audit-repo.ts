import { monotonicFactory } from "ulid";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { AuditLogEntry } from "../types.js";

const ulid = monotonicFactory();

/** "audit" - every Admin/Leader action (SPEC.md's Audit Log), kept for
 *  good. "activity" - what Members do for themselves (join, RSVP, edit
 *  their profile...), kept ACTIVITY_RETENTION_DAYS. Both are one
 *  partition each, PK=<partition>, SK=<ulid> - fine at this product's
 *  scale; revisit if member activity ever makes its partition hot. */
export type AuditLogName = "audit" | "activity";

const PARTITION: Record<AuditLogName, string> = {
  audit: "ADMIN#AUDIT",
  activity: "ADMIN#ACTIVITY",
};

/** Matches the Privacy Policy's "How long we keep it" (LegalContent.tsx). */
export const ACTIVITY_RETENTION_DAYS = 365;

function key(log: AuditLogName, id: string) {
  return { PK: PARTITION[log], SK: id };
}

export async function record(actorId: string, action: string, target: string): Promise<void> {
  const entry: AuditLogEntry = {
    id: ulid(),
    actorId,
    action,
    target,
    at: new Date().toISOString(),
  };
  await ddb.send(
    new PutCommand({ TableName: TABLE_NAME, Item: { ...entry, ...key("audit", entry.id) } }),
  );
}

// A Member's own action - same entry shape as record(), its own log.
// Never throws: a lost activity entry isn't worth failing the RSVP/join
// /profile edit it describes.
export async function recordActivity(
  actorId: string,
  action: string,
  target: string,
): Promise<void> {
  const now = Date.now();
  const entry: AuditLogEntry = {
    id: ulid(now),
    actorId,
    action,
    target,
    at: new Date(now).toISOString(),
  };
  try {
    await ddb.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          ...entry,
          ...key("activity", entry.id),
          // The table's TTL attribute (infra/lib/constructs/table.ts).
          ttl: Math.floor(now / 1000) + ACTIVITY_RETENTION_DAYS * 24 * 60 * 60,
        },
      }),
    );
  } catch (err) {
    console.error("Could not record activity", action, err);
  }
}

export interface AuditPage {
  entries: AuditLogEntry[];
  nextCursor: string | undefined;
}

// Most-recent-first, since that's what an Admin reviewing the log wants.
export async function list(
  limit = 50,
  before?: string,
  log: AuditLogName = "audit",
): Promise<AuditPage> {
  const pk = PARTITION[log];
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: before ? "PK = :pk AND SK < :before" : "PK = :pk",
      ExpressionAttributeValues: before ? { ":pk": pk, ":before": before } : { ":pk": pk },
      ScanIndexForward: false,
      Limit: limit,
    }),
  );
  const entries = (result.Items ?? []) as AuditLogEntry[];
  return { entries, nextCursor: entries.at(-1)?.id };
}
