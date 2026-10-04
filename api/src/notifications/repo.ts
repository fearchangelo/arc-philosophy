import { monotonicFactory } from "ulid";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { sendPushToUser } from "../push/send.js";
import type { Notification, NotificationType } from "../types.js";

const ulid = monotonicFactory();

// PK=USER#<userId>, SK=NOTIFICATION#<id> - a per-user inbox, not
// feature-flagged (see types.ts's Notification comment). `id` is either a
// ULID (role_elevated - one real event, always a fresh notification) or a
// deterministic string (meeting_reminder - see createNotification's
// `idempotencyId`), so it doubles as the exact SK suffix: markRead/
// deleteNotification below construct the key straight from it, no lookup
// needed.
function key(userId: string, id: string) {
  return { PK: `USER#${userId}`, SK: `NOTIFICATION#${id}` };
}

// `idempotencyId`, when given, replaces the default ULID and is written
// with a conditional check - a second call with the same id is a no-op
// (returns null) rather than a duplicate notification. This is what makes
// the meeting-reminder job safe to rerun: it's the only caller that passes
// one.
export async function createNotification(input: {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
  idempotencyId?: string;
}): Promise<Notification | null> {
  const notification: Notification = {
    id: input.idempotencyId ?? ulid(),
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body ?? null,
    link: input.link ?? null,
    read: false,
    createdAt: new Date().toISOString(),
  };
  try {
    await ddb.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: { ...notification, ...key(input.userId, notification.id) },
        ConditionExpression: "attribute_not_exists(PK)",
      }),
    );
    // Also on the user's phones, if they have the mobile app (push/send.ts)
    // - only for a genuinely new notification, so the reminder job's
    // idempotent reruns never push twice. Never throws.
    await sendPushToUser(input.userId, {
      title: notification.title,
      body: notification.body,
      link: notification.link,
    });
    return notification;
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) return null;
    throw err;
  }
}

// Newest-first, for the inbox view. Unbounded - a signed-in user's own
// inbox is small enough (two producers, both one-off-per-event) that
// pagination isn't worth it yet; revisit if that stops being true.
export async function listNotifications(userId: string): Promise<Notification[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `USER#${userId}`, ":prefix": "NOTIFICATION#" },
    }),
  );
  return ((result.Items ?? []) as Notification[]).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export async function markRead(userId: string, id: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId, id),
      UpdateExpression: "SET #r = :true",
      ExpressionAttributeNames: { "#r": "read" },
      ExpressionAttributeValues: { ":true": true },
      ConditionExpression: "attribute_exists(PK)",
    }),
  );
}

export async function deleteNotification(userId: string, id: string): Promise<void> {
  await ddb.send(new DeleteCommand({ TableName: TABLE_NAME, Key: key(userId, id) }));
}
