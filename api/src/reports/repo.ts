import { randomUUID } from "node:crypto";
import { QueryCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { Report } from "../types.js";

// PK=CHAPTER#<chapterId>, SK=REPORT#<id> - feature-flagged ("reporting"),
// per chapter like the member roster and RSVP list (both Leader/Admin-only
// oversight data, not network-wide).
function key(chapterId: string, id: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: `REPORT#${id}` };
}

export async function createReport(input: {
  chapterId: string;
  reportedUserId: string;
  reportedUserName: string;
  reportedBy: string;
  reportedByName: string;
  reason: string;
}): Promise<Report> {
  const report: Report = {
    id: randomUUID(),
    chapterId: input.chapterId,
    reportedUserId: input.reportedUserId,
    reportedUserName: input.reportedUserName,
    reportedBy: input.reportedBy,
    reportedByName: input.reportedByName,
    reason: input.reason,
    status: "open",
    createdAt: new Date().toISOString(),
    resolvedAt: null,
    resolvedBy: null,
  };
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...report, ...key(input.chapterId, report.id) },
    }),
  );
  return report;
}

// Newest-first, for the chapter's Leader/Admin review panel.
export async function listReports(chapterId: string): Promise<Report[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `CHAPTER#${chapterId}`, ":prefix": "REPORT#" },
    }),
  );
  return ((result.Items ?? []) as Report[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function resolveReport(
  chapterId: string,
  id: string,
  resolvedBy: string,
): Promise<Report> {
  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(chapterId, id),
      UpdateExpression: "SET #status = :status, resolvedAt = :resolvedAt, resolvedBy = :resolvedBy",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: {
        ":status": "resolved",
        ":resolvedAt": new Date().toISOString(),
        ":resolvedBy": resolvedBy,
      },
      ConditionExpression: "attribute_exists(PK)",
      ReturnValues: "ALL_NEW",
    }),
  );
  return result.Attributes as Report;
}
