import { monotonicFactory } from "ulid";
import {
  BatchWriteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { InboxEntry, InboxMessage, InboxThread, SenderRole } from "../types.js";

const ulid = monotonicFactory();

export const MAX_SUBJECT_LENGTH = 150;
export const MAX_BODY_LENGTH = 5000;

// Direct messages (see types.ts's InboxThread): a thread's own items live
// under PK=THREAD#<id> (META + one MESSAGE#<ulid> per message - the same
// SK shape as chat, so privacy/personal-data.ts exports and deletes a
// sender's messages without knowing about inboxes), and every participant
// gets an InboxEntry under their own USER#<id> partition, which is what
// the Inbox list and its unread badge read.

function threadPk(threadId: string) {
  return `THREAD#${threadId}`;
}

function entryKey(userId: string, threadId: string) {
  return { PK: `USER#${userId}`, SK: `INBOX#${threadId}` };
}

function strip<T>(item: T & { PK?: unknown; SK?: unknown }): T {
  const { PK: _pk, SK: _sk, ...rest } = item;
  return rest as T;
}

/** One ongoing conversation per member per group with its Facilitators. */
export function memberThreadId(chapterId: string, memberId: string): string {
  return `m-${chapterId}-${memberId}`;
}

export function newAnnouncementId(): string {
  return `a-${ulid()}`;
}

export function cleanSubject(value: unknown): string {
  const subject = typeof value === "string" ? value.trim() : "";
  if (!subject) throw new Error("Add a subject");
  if (subject.length > MAX_SUBJECT_LENGTH) throw new Error("That subject is too long");
  return subject;
}

export function cleanBody(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new Error("Write a message");
  if (text.length > MAX_BODY_LENGTH) throw new Error("That message is too long");
  return text;
}

/** A one-line preview of a Markdown message for the Inbox list. */
export function snippetOf(body: string): string {
  const plain = body
    .replace(/[#*_~`>[\]()-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > 120 ? `${plain.slice(0, 117)}...` : plain;
}

export async function getThread(threadId: string): Promise<InboxThread | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: { PK: threadPk(threadId), SK: "META" } }),
  );
  return result.Item ? strip(result.Item as InboxThread) : undefined;
}

export async function putThread(thread: InboxThread): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...thread, PK: threadPk(thread.id), SK: "META" },
    }),
  );
}

export async function addMessage(input: {
  threadId: string;
  chapterId: string;
  senderId: string;
  senderName: string;
  senderProfilePictureUrl: string | null;
  senderRole: SenderRole;
  body: string;
  subject?: string;
  /** A copy of an announcement keeps the original's id and time. */
  id?: string;
  sentAt?: string;
  announcementId?: string;
}): Promise<InboxMessage> {
  const { id, sentAt, subject, announcementId, ...rest } = input;
  const message: InboxMessage = {
    id: id ?? ulid(),
    ...rest,
    sentAt: sentAt ?? new Date().toISOString(),
    ...(subject ? { subject } : {}),
    ...(announcementId ? { announcementId } : {}),
  };
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...message, PK: threadPk(input.threadId), SK: `MESSAGE#${message.id}` },
    }),
  );
  return message;
}

export async function getMessage(
  threadId: string,
  messageId: string,
): Promise<InboxMessage | undefined> {
  const result = await ddb.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: threadPk(threadId), SK: `MESSAGE#${messageId}` },
    }),
  );
  return result.Item ? strip(result.Item as InboxMessage) : undefined;
}

/** Replaces a message's text, or (body null) deletes it - the item stays
 *  as a "Message deleted" placeholder. Missing (a copy whose recipient's
 *  conversation is gone): nothing happens. */
export async function changeMessage(
  threadId: string,
  messageId: string,
  body: string | null,
): Promise<void> {
  const now = new Date().toISOString();
  await ddb
    .send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: threadPk(threadId), SK: `MESSAGE#${messageId}` },
        ConditionExpression: "attribute_exists(PK)",
        UpdateExpression:
          body === null
            ? "SET body = :empty, deleted = :true, editedAt = :now REMOVE subject"
            : "SET body = :body, editedAt = :now",
        ExpressionAttributeValues:
          body === null
            ? { ":empty": "", ":true": true, ":now": now }
            : { ":body": body, ":now": now },
      }),
    )
    .catch((err: unknown) => {
      if ((err as { name?: string }).name !== "ConditionalCheckFailedException") throw err;
    });
}

/** After the last message changed: these users' Inbox rows for the thread
 *  show its new text - only rows still showing that message (lastAt). */
export async function refreshEntrySnippets(
  threadId: string,
  userIds: string[],
  message: Pick<InboxMessage, "sentAt">,
  body: string | null,
): Promise<void> {
  await Promise.all(
    [...new Set(userIds)].map((userId) =>
      ddb
        .send(
          new UpdateCommand({
            TableName: TABLE_NAME,
            Key: entryKey(userId, threadId),
            ConditionExpression: "attribute_exists(PK) AND lastAt = :at",
            UpdateExpression: "SET lastSnippet = :snippet, lastDeleted = :deleted",
            ExpressionAttributeValues: {
              ":at": message.sentAt,
              ":snippet": body === null ? "" : snippetOf(body),
              ":deleted": body === null,
            },
          }),
        )
        .catch((err: unknown) => {
          if ((err as { name?: string }).name !== "ConditionalCheckFailedException") throw err;
        }),
    ),
  );
}

/** Oldest first. */
export async function listMessages(threadId: string): Promise<InboxMessage[]> {
  const items: InboxMessage[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": threadPk(threadId), ":prefix": "MESSAGE#" },
        ExclusiveStartKey: start,
      }),
    );
    items.push(...((page.Items ?? []) as InboxMessage[]).map(strip));
    start = page.LastEvaluatedKey;
  } while (start);
  return items;
}

/** Writes (or overwrites) one InboxEntry per user - 25 per batch call. */
export async function putEntries(entries: InboxEntry[]): Promise<void> {
  const requests = entries.map((entry) => ({
    PutRequest: { Item: { ...entry, ...entryKey(entry.userId, entry.threadId) } },
  }));
  const batches: Array<typeof requests> = [];
  for (let i = 0; i < requests.length; i += 25) batches.push(requests.slice(i, i + 25));
  // A handful of batches in flight at once keeps a big group's
  // announcement well inside the API's time limit.
  for (let i = 0; i < batches.length; i += 8) {
    await Promise.all(
      batches.slice(i, i + 8).map(async (batch) => {
        let pending: Record<string, unknown>[] | undefined = batch;
        for (let attempt = 0; pending && pending.length > 0 && attempt < 5; attempt++) {
          const result = await ddb.send(
            new BatchWriteCommand({
              RequestItems: { [TABLE_NAME]: pending as typeof batch },
            }),
          );
          pending = result.UnprocessedItems?.[TABLE_NAME] as Record<string, unknown>[] | undefined;
        }
      }),
    );
  }
}

export async function getEntry(userId: string, threadId: string): Promise<InboxEntry | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: entryKey(userId, threadId) }),
  );
  return result.Item ? strip(result.Item as InboxEntry) : undefined;
}

/** Newest activity first. */
export async function listEntries(userId: string): Promise<InboxEntry[]> {
  const items: InboxEntry[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": `USER#${userId}`, ":prefix": "INBOX#" },
        ExclusiveStartKey: start,
      }),
    );
    items.push(...((page.Items ?? []) as InboxEntry[]).map(strip));
    start = page.LastEvaluatedKey;
  } while (start);
  return items.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

export async function markEntryRead(userId: string, threadId: string): Promise<void> {
  await ddb
    .send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: entryKey(userId, threadId),
        UpdateExpression: "SET unread = :false",
        ConditionExpression: "attribute_exists(PK)",
        ExpressionAttributeValues: { ":false": false },
      }),
    )
    .catch((err: unknown) => {
      if ((err as { name?: string }).name !== "ConditionalCheckFailedException") throw err;
    });
}
