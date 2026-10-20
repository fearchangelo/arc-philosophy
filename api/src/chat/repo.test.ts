import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import {
  deleteMessage,
  editMessage,
  listMessagesSince,
  postMessage,
  redactDeleted,
} from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("postMessage", () => {
  it("rejects empty text without writing to the table", async () => {
    await expect(postMessage("c1", "u1", "Alex", null, "member", "   ")).rejects.toThrow(/empty/);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("rejects text over the length limit", async () => {
    await expect(
      postMessage("c1", "u1", "Alex", null, "member", "x".repeat(2001)),
    ).rejects.toThrow(/2000 characters/);
  });

  it("rejects a non-Google link", async () => {
    await expect(
      postMessage(
        "c1",
        "u1",
        "Alex",
        null,
        "member",
        "check this out https://spam-site.xyz/promo",
      ),
    ).rejects.toThrow(/Google/);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("rejects a protocol-less spam-shortener-shaped link", async () => {
    await expect(
      postMessage("c1", "u1", "Alex", null, "member", "bit.ly/xyz123 free stuff"),
    ).rejects.toThrow(/Google/);
  });

  it("allows a Google Docs/Forms/Meet link through", async () => {
    ddbMock.on(PutCommand).resolves({});

    const message = await postMessage(
      "c1",
      "u1",
      "Alex",
      null,
      "leader",
      "Here's the host doc: https://docs.google.com/document/d/abc123",
    );

    expect(message.text).toContain("docs.google.com");
  });

  it("allows plain text mentioning a company name with no actual link", async () => {
    ddbMock.on(PutCommand).resolves({});

    const message = await postMessage("c1", "u1", "Alex", null, "member", "I love my Kindle");

    expect(message.text).toBe("I love my Kindle");
  });

  it("stores the trimmed text with the sender's name, picture, and role", async () => {
    ddbMock.on(PutCommand).resolves({});

    const message = await postMessage(
      "c1",
      "u1",
      "Alex Example",
      "https://example.com/photo.jpg",
      "leader",
      "  hello \u{1F44B}  ",
    );

    expect(message.text).toBe("hello \u{1F44B}");
    expect(message.senderName).toBe("Alex Example");
    expect(message.senderProfilePictureUrl).toBe("https://example.com/photo.jpg");
    expect(message.senderRole).toBe("leader");
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
  });
});

describe("listMessagesSince", () => {
  it("never uses a FilterExpression - DynamoDB rejects one that references a key attribute like SK", async () => {
    // Regression: an earlier version filtered on `begins_with(SK, ...)`,
    // which DynamoDB's real service rejects outright with a
    // ValidationException ("Filter Expression can only contain
    // non-primary key attributes") - a mocked ddb client happily accepts
    // any expression shape, so this class of bug only surfaces against
    // the real service. Asserting FilterExpression is never set is the
    // regression guard the mock *can* actually enforce.
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await listMessagesSince("c1", "01AAA");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.FilterExpression).toBeUndefined();
  });

  it("queries the full MESSAGE# range when no cursor is given", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await listMessagesSince("c1");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.KeyConditionExpression).toBe("PK = :pk AND SK BETWEEN :from AND :to");
    expect(call?.ExpressionAttributeValues).toEqual({
      ":pk": "CHAPTER#c1",
      ":from": "MESSAGE#",
      ":to": "MESSAGE#~",
    });
  });

  it("starts strictly after the given cursor", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await listMessagesSince("c1", "01ABC");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toEqual({
      ":pk": "CHAPTER#c1",
      ":from": "MESSAGE#01ABC!",
      ":to": "MESSAGE#~",
    });
  });

  it("scopes the query to the MESSAGE# range, excluding sibling item types", async () => {
    // A chapter's PK also holds METADATA, MEETING#, RECURRENCE, and
    // TOPIC_OVERRIDE# items, several of which sort lexicographically
    // after any MESSAGE# value - the ":to" bound must exclude them.
    ddbMock.on(QueryCommand).resolves({ Items: [{ id: "01BBB", text: "a real message" }] });

    await listMessagesSince("c1", "01AAA");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues?.[":to"]).toBe("MESSAGE#~");
  });

  it("returns the last message's id as the next cursor", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { id: "01AAA", text: "hi" },
        { id: "01BBB", text: "there" },
      ],
    });

    const page = await listMessagesSince("c1");

    expect(page.nextCursor).toBe("01BBB");
  });
});

describe("deleteMessage", () => {
  it("marks the message without touching its text, and logs the deletion", async () => {
    ddbMock.on(UpdateCommand).resolves({});
    ddbMock.on(PutCommand).resolves({});
    await deleteMessage("c1", "m1", "leader1", false, new Date("2026-10-20T10:00:00Z"));

    const update = ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
    expect(update.Key).toEqual({ PK: "CHAPTER#c1", SK: "MESSAGE#m1" });
    expect(update.UpdateExpression).toBe(
      "SET deletedAt = :at, deletedBy = :by, deletedByAuthor = :author",
    );
    const log = ddbMock.commandCalls(PutCommand)[0].args[0].input.Item;
    expect(log).toMatchObject({
      PK: "MSGDEL#c1",
      SK: "2026-10-20T10:00:00.000Z#m1",
      messageId: "m1",
    });
  });

  it("reports a missing message as not found", async () => {
    ddbMock
      .on(UpdateCommand)
      .rejects(Object.assign(new Error("x"), { name: "ConditionalCheckFailedException" }));
    await expect(deleteMessage("c1", "nope", "leader1")).rejects.toThrow("Message not found");
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });
});

describe("redactDeleted", () => {
  const message = {
    chapterId: "c1",
    id: "m1",
    senderId: "u1",
    senderName: "Alex",
    senderProfilePictureUrl: "https://x/p.jpg",
    senderRole: "member" as const,
    text: "something rude",
    sentAt: "2026-10-20T09:00:00.000Z",
  };

  it("leaves a normal message alone", () => {
    expect(redactDeleted(message)).toEqual(message);
  });

  it("strips the text and author from a deleted one", () => {
    const out = redactDeleted({ ...message, deletedAt: "x", deletedBy: "leader1" });
    expect(out).toMatchObject({ id: "m1", text: "", senderId: "", senderName: "", deleted: true });
    expect(out.senderProfilePictureUrl).toBeNull();
    expect(out).not.toHaveProperty("deletedBy");
  });
});

describe("editMessage", () => {
  const original = {
    chapterId: "c1",
    id: "m1",
    senderId: "u1",
    senderName: "Alex",
    senderProfilePictureUrl: null,
    senderRole: "member",
    text: "first try",
    sentAt: "x",
  };

  it("keeps the earlier wording and logs the change", async () => {
    ddbMock.on(GetCommand).resolves({ Item: original });
    ddbMock.on(UpdateCommand).resolves({ Attributes: { ...original, text: "fixed" } });
    ddbMock.on(PutCommand).resolves({});

    const out = await editMessage("c1", "m1", "u1", " fixed ");

    expect(out.text).toBe("fixed");
    const update = ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
    expect(update.ExpressionAttributeValues).toMatchObject({
      ":previous": ["first try"],
      ":old": "first try",
      ":text": "fixed",
    });
    expect(ddbMock.commandCalls(PutCommand)[0].args[0].input.Item).toMatchObject({
      PK: "MSGDEL#c1",
      messageId: "m1",
    });
  });

  it("refuses someone else's message", async () => {
    ddbMock.on(GetCommand).resolves({ Item: original });
    await expect(editMessage("c1", "m1", "u2", "hijack")).rejects.toThrow(/own messages/);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it("refuses a deleted message", async () => {
    ddbMock.on(GetCommand).resolves({ Item: { ...original, deletedAt: "y" } });
    await expect(editMessage("c1", "m1", "u1", "x")).rejects.toThrow(/not found/);
  });
});

describe("redactDeleted for an author's own delete", () => {
  it("marks it removed and never exposes the text", () => {
    const out = redactDeleted({
      chapterId: "c1",
      id: "m1",
      senderId: "u1",
      senderName: "Alex",
      senderProfilePictureUrl: null,
      senderRole: "member",
      text: "oops",
      sentAt: "x",
      deletedAt: "y",
      deletedByAuthor: true,
    });
    expect(out).toMatchObject({ removed: true, deleted: true, text: "" });
  });

  it("never sends edit history", () => {
    const out = redactDeleted({
      chapterId: "c1",
      id: "m1",
      senderId: "u1",
      senderName: "Alex",
      senderProfilePictureUrl: null,
      senderRole: "member",
      text: "now",
      sentAt: "x",
      editedAt: "y",
      editHistory: ["before"],
    });
    expect(out).not.toHaveProperty("editHistory");
    expect(out.editedAt).toBe("y");
  });
});

describe("editMessage", () => {
  const original = {
    chapterId: "c1",
    id: "m1",
    senderId: "u1",
    senderName: "Alex",
    senderProfilePictureUrl: null,
    senderRole: "member",
    text: "first try",
    sentAt: "x",
  };

  it("keeps the earlier wording and logs the change", async () => {
    ddbMock.on(GetCommand).resolves({ Item: original });
    ddbMock.on(UpdateCommand).resolves({ Attributes: { ...original, text: "fixed" } });
    ddbMock.on(PutCommand).resolves({});

    const out = await editMessage("c1", "m1", "u1", " fixed ");

    expect(out.text).toBe("fixed");
    const update = ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
    expect(update.ExpressionAttributeValues).toMatchObject({
      ":previous": ["first try"],
      ":old": "first try",
      ":text": "fixed",
    });
    expect(ddbMock.commandCalls(PutCommand)[0].args[0].input.Item).toMatchObject({
      PK: "MSGDEL#c1",
      messageId: "m1",
    });
  });

  it("refuses someone else's message", async () => {
    ddbMock.on(GetCommand).resolves({ Item: original });
    await expect(editMessage("c1", "m1", "u2", "hijack")).rejects.toThrow(/own messages/);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it("refuses a deleted message", async () => {
    ddbMock.on(GetCommand).resolves({ Item: { ...original, deletedAt: "y" } });
    await expect(editMessage("c1", "m1", "u1", "x")).rejects.toThrow(/not found/);
  });
});

describe("redactDeleted for an author's own delete", () => {
  const msg = {
    chapterId: "c1",
    id: "m1",
    senderId: "u1",
    senderName: "Alex",
    senderProfilePictureUrl: null,
    senderRole: "member" as const,
    sentAt: "x",
  };

  it("marks it removed and never exposes the text", () => {
    const out = redactDeleted({ ...msg, text: "oops", deletedAt: "y", deletedByAuthor: true });
    expect(out).toMatchObject({ removed: true, deleted: true, text: "" });
  });

  it("never sends edit history", () => {
    const out = redactDeleted({ ...msg, text: "now", editedAt: "y", editHistory: ["before"] });
    expect(out).not.toHaveProperty("editHistory");
    expect(out.editedAt).toBe("y");
  });
});
