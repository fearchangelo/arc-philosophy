import { monotonicFactory } from "ulid";
import { PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { ChatMessage, SenderRole } from "../types.js";

const ulid = monotonicFactory();

const MAX_MESSAGE_LENGTH = 2000;

// App Notes' "no links unless it's a google link. Preventing spammers" -
// matches an explicit http(s)://, a bare "www.", or a "word.tld" shape
// (covers a protocol-less spam link like "bit.ly/xyz") rather than every
// possible URL-looking substring, so an ordinary mention of a product or
// company name in conversation doesn't get flagged as a link.
const URL_PATTERN =
  /\b(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9-]+\.(?:com|net|org|io|co|me|ly|to|club|info|biz|xyz|gle|app)\b[^\s]*/gi;
// Google's own domains and URL shorteners - the one class of link this
// app actually needs people to be able to share (a host document on
// Drive, a Google Form, a Meet link).
const ALLOWED_LINK_HOSTS = /(^|\.)google\.[a-z.]+$|^goo\.gl$|^forms\.gle$|^g\.co$/i;

function hostnameOf(urlLike: string): string | null {
  const withProtocol = /^https?:\/\//i.test(urlLike) ? urlLike : `https://${urlLike}`;
  try {
    return new URL(withProtocol).hostname;
  } catch {
    return null;
  }
}

function containsDisallowedLink(text: string): boolean {
  const matches = text.match(URL_PATTERN) ?? [];
  return matches.some((match) => {
    const hostname = hostnameOf(match);
    return !hostname || !ALLOWED_LINK_HOSTS.test(hostname);
  });
}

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
  senderName: string,
  senderProfilePictureUrl: string | null,
  senderRole: SenderRole,
  text: string,
): Promise<ChatMessage> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Message text must not be empty");
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message text must be ${MAX_MESSAGE_LENGTH} characters or fewer`);
  }
  if (containsDisallowedLink(trimmed)) {
    throw new Error("Links aren't allowed in chat, except Google links (Docs, Forms, Meet, etc.)");
  }

  const message: ChatMessage = {
    chapterId,
    id: ulid(),
    senderId,
    senderName,
    senderProfilePictureUrl,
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
//
// This chapter's PK also holds METADATA, MEMBER#, MEETING#, RECURRENCE,
// and TOPIC_OVERRIDE# items, several of which sort lexicographically
// *after* any "MESSAGE#<ulid>" value - so this needs to be scoped to the
// MESSAGE# range, not just "greater than `since`". DynamoDB allows only
// one operator in a KeyConditionExpression's sort-key clause (no
// combining `>` with begins_with), and a FilterExpression can't reference
// a key attribute like SK at all (an earlier version of this function
// tried exactly that and DynamoDB rejected every request with it as a
// ValidationException - the mocked tests didn't catch it because the
// mock never validates real DynamoDB expression rules, only that we sent
// the shape we intended to). BETWEEN is the one range form the sort key
// does support, so it's used for both branches here.
export async function listMessagesSince(chapterId: string, since?: string): Promise<MessagePage> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
      ExpressionAttributeValues: {
        ":pk": `CHAPTER#${chapterId}`,
        // Appending any character to `since` produces a lower bound
        // strictly greater than that exact (already-seen) key: ULIDs are
        // a fixed 26 characters and unique, so any later real message's
        // key differs from it within those 26 characters - the
        // comparison resolves there, before the appended character is
        // ever considered, so what's appended doesn't matter beyond
        // making the bound longer than an exact match.
        ":from": since ? `MESSAGE#${since}!` : "MESSAGE#",
        // "~" sorts above every character in a ULID's alphabet (digits
        // and uppercase letters), so this bound includes every message
        // without reaching into the chapter's other item types.
        ":to": "MESSAGE#~",
      },
    }),
  );
  const messages = (result.Items ?? []) as ChatMessage[];
  return { messages, nextCursor: messages.at(-1)?.id };
}

// A Facilitator/Admin deleting a message (DELETE .../messages/{id}) only
// marks it: the original text and author stay on the item (for the audit
// trail), and redactDeleted below is what keeps them from ever being sent
// to a client. A second item, PK=MSGDEL#<chapterId>, logs the deletion by
// time so the 5-second poll can tell clients that already have the
// message to swap it out (listRecentDeletions) - the cursor-based poll
// only ever returns *new* messages, never an edit to an old one. Its
// `ttl` lets DynamoDB clear the log once no live client could need it.
const DELETION_LOG_TTL_SECONDS = 24 * 60 * 60;

export async function deleteMessage(
  chapterId: string,
  messageId: string,
  deletedBy: string,
  now = new Date(),
): Promise<void> {
  const deletedAt = now.toISOString();
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: key(chapterId, messageId),
        UpdateExpression: "SET deletedAt = :at, deletedBy = :by",
        ConditionExpression: "attribute_exists(PK)",
        ExpressionAttributeValues: { ":at": deletedAt, ":by": deletedBy },
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
      throw new Error("Message not found");
    }
    throw err;
  }
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        PK: `MSGDEL#${chapterId}`,
        SK: `${deletedAt}#${messageId}`,
        messageId,
        ttl: Math.floor(now.getTime() / 1000) + DELETION_LOG_TTL_SECONDS,
      },
    }),
  );
}

// Ids of messages deleted at or after `sinceIso`.
export async function listRecentDeletions(chapterId: string, sinceIso: string): Promise<string[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND SK >= :since",
      ExpressionAttributeValues: { ":pk": `MSGDEL#${chapterId}`, ":since": sinceIso },
    }),
  );
  return (result.Items ?? []).map((item) => item.messageId as string);
}

// What a client sees for a deleted message: no text and no author - the
// web app shows "This message was deleted by a moderator." with a
// nameless avatar.
export function redactDeleted(message: ChatMessage): ChatMessage {
  if (!message.deletedAt) return message;
  return {
    chapterId: message.chapterId,
    id: message.id,
    senderId: "",
    senderName: "",
    senderProfilePictureUrl: null,
    senderRole: message.senderRole,
    text: "",
    sentAt: message.sentAt,
    deleted: true,
  };
}
