import { monotonicFactory } from "ulid";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { ChatMessage, SenderRole } from "../types.js";

const ulid = monotonicFactory();

const MAX_MESSAGE_LENGTH = 2000;

// PK=CHAPTER#<chapterId>, SK=MESSAGE#<ulid>. ULIDs are lexicographically
// sortable by creation time, which is what makes short-polling by cursor
// (docs/PLAN.md's Stack section: chat is polling, not WebSockets) a plain
// range query instead of needing a separate timestamp index.
function key(chapterId: string, messageId: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: `MESSAGE#${messageId}` };
}

export async function postMessage(
  chapterId: string,
  senderId: string,
  senderRole: SenderRole,
  text: string,
): Promise<ChatMessage> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Message text must not be empty");
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message text must be ${MAX_MESSAGE_LENGTH} characters or fewer`);
  }

  const message: ChatMessage = {
    chapterId,
    id: ulid(),
    senderId,
    senderRole,
    text: trimmed,
    sentAt: new Date().toISOString(),
  };
  await ddb.send(
    new PutCommand({ TableName: TABLE_NAME, Item: { ...message, ...key(chapterId, message.id) } }),
  );
  return message;
}

export interface MessagePage {
  messages: ChatMessage[];
  /** Pass back as `since` to fetch only messages after this page. */
  nextCursor: string | undefined;
}

// `since` is the last message id a client has already seen (exclusive).
export async function listMessagesSince(chapterId: string, since?: string): Promise<MessagePage> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: since
        ? "PK = :pk AND SK > :since"
        : "PK = :pk AND begins_with(SK, :prefix)",
      // `SK > :since` alone isn't scoped to the MESSAGE# range - this
      // chapter's PK also holds METADATA, MEMBER#, MEETING#, RECURRENCE,
      // and TOPIC_OVERRIDE# items, several of which sort lexicographically
      // *after* any "MESSAGE#<ulid>" value and would otherwise leak into
      // the poll response. The no-cursor branch already scopes correctly
      // via begins_with in its key condition; this filter gives the
      // cursor branch the same effective bound (DynamoDB doesn't allow
      // combining `>` and `begins_with` in one KeyConditionExpression).
      FilterExpression: since ? "begins_with(SK, :prefix)" : undefined,
      ExpressionAttributeValues: since
        ? { ":pk": `CHAPTER#${chapterId}`, ":since": `MESSAGE#${since}`, ":prefix": "MESSAGE#" }
        : { ":pk": `CHAPTER#${chapterId}`, ":prefix": "MESSAGE#" },
    }),
  );
  const messages = (result.Items ?? []) as ChatMessage[];
  return { messages, nextCursor: messages.at(-1)?.id };
}
