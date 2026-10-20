import { monotonicFactory } from "ulid";
import {
  BatchGetCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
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

// Shared by postMessage and editMessage - an edit can't sneak in what a
// new message couldn't.
function validateText(text: string): string {
  const trimmed = (text ?? "").trim();
  if (!trimmed) throw new Error("Message text must not be empty");
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message text must be ${MAX_MESSAGE_LENGTH} characters or fewer`);
  }
  if (containsDisallowedLink(trimmed)) {
    throw new Error("Links aren't allowed in chat, except Google links (Docs, Forms, Meet, etc.)");
  }
  return trimmed;
}

export async function postMessage(
  chapterId: string,
  senderId: string,
  senderName: string,
  senderProfilePictureUrl: string | null,
  senderRole: SenderRole,
  text: string,
): Promise<ChatMessage> {
  const trimmed = validateText(text);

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

// Deleting (DELETE .../messages/{id}) only marks a message: the original
// text and author stay on the item (for the audit trail), and
// redactDeleted below decides what a client may see. Its author deleting
// it (deletedByAuthor) hides it from everyone outright; a Facilitator/
// Admin deleting someone else's leaves a "deleted by a moderator"
// placeholder. Editing keeps each earlier wording in editHistory.
//
// Each edit/delete is also logged by time under PK=MSGDEL#<chapterId>
// (the name predates edits) so the 5-second poll can hand clients the
// new version of a message they already have (listRecentChanges) - the
// cursor-based poll only ever returns *new* messages. `ttl` lets DynamoDB
// clear the log once no live client could need it.
const CHANGE_LOG_TTL_SECONDS = 24 * 60 * 60;

async function logChange(chapterId: string, messageId: string, at: Date): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        PK: `MSGDEL#${chapterId}`,
        SK: `${at.toISOString()}#${messageId}`,
        messageId,
        ttl: Math.floor(at.getTime() / 1000) + CHANGE_LOG_TTL_SECONDS,
      },
    }),
  );
}

function notFound(err: unknown): never {
  if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
    throw new Error("Message not found");
  }
  throw err;
}

export async function getMessage(
  chapterId: string,
  messageId: string,
): Promise<ChatMessage | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: key(chapterId, messageId) }),
  );
  return result.Item as ChatMessage | undefined;
}

export async function deleteMessage(
  chapterId: string,
  messageId: string,
  deletedBy: string,
  byAuthor = false,
  now = new Date(),
): Promise<void> {
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: key(chapterId, messageId),
        UpdateExpression: "SET deletedAt = :at, deletedBy = :by, deletedByAuthor = :author",
        ConditionExpression: "attribute_exists(PK)",
        ExpressionAttributeValues: {
          ":at": now.toISOString(),
          ":by": deletedBy,
          ":author": byAuthor,
        },
      }),
    );
  } catch (err) {
    notFound(err);
  }
  await logChange(chapterId, messageId, now);
}

// Only the sender may edit (checked here too, not just in the handler),
// and not once it's deleted. The current wording goes onto editHistory;
// the update only applies if the text is still what was just read, so two
// quick edits can't lose one.
export async function editMessage(
  chapterId: string,
  messageId: string,
  senderId: string,
  text: string,
  now = new Date(),
): Promise<ChatMessage> {
  const trimmed = validateText(text);
  const current = await getMessage(chapterId, messageId);
  if (!current || current.deletedAt) throw new Error("Message not found");
  if (current.senderId !== senderId) throw new Error("You can only edit your own messages");
  let updated: ChatMessage;
  try {
    const result = await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: key(chapterId, messageId),
        UpdateExpression:
          "SET editHistory = list_append(if_not_exists(editHistory, :empty), :previous), #text = :text, editedAt = :at",
        ConditionExpression: "#text = :old AND attribute_not_exists(deletedAt)",
        ExpressionAttributeNames: { "#text": "text" },
        ExpressionAttributeValues: {
          ":empty": [],
          ":previous": [current.text],
          ":old": current.text,
          ":text": trimmed,
          ":at": now.toISOString(),
        },
        ReturnValues: "ALL_NEW",
      }),
    );
    updated = result.Attributes as ChatMessage;
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
      throw new Error("This message changed - reload and try again");
    }
    throw err;
  }
  await logChange(chapterId, messageId, now);
  return updated;
}

// Messages edited or deleted at or after `sinceIso`, as they are now.
export async function listRecentChanges(
  chapterId: string,
  sinceIso: string,
): Promise<ChatMessage[]> {
  const log = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND SK >= :since",
      ExpressionAttributeValues: { ":pk": `MSGDEL#${chapterId}`, ":since": sinceIso },
    }),
  );
  const ids = [...new Set((log.Items ?? []).map((item) => item.messageId as string))];
  if (ids.length === 0) return [];
  const messages: ChatMessage[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const result = await ddb.send(
      new BatchGetCommand({
        RequestItems: {
          [TABLE_NAME]: { Keys: ids.slice(i, i + 100).map((id) => key(chapterId, id)) },
        },
      }),
    );
    messages.push(...((result.Responses?.[TABLE_NAME] ?? []) as ChatMessage[]));
  }
  return messages;
}

// What a client sees for a deleted message: no text and no author - the
// web app shows "This message was deleted by a moderator." with a
// nameless avatar.
export function redactDeleted(message: ChatMessage): ChatMessage {
  if (!message.deletedAt) {
    // Earlier wordings stay server-side only.
    const { editHistory: _history, ...visible } = message;
    return visible;
  }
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
    // Its author deleted it: clients drop it entirely rather than showing
    // the moderator placeholder.
    ...(message.deletedByAuthor ? { removed: true } : {}),
  };
}
