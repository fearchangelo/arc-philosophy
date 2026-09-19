import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { listMessagesSince, postMessage } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("postMessage", () => {
  it("rejects empty text without writing to the table", async () => {
    await expect(postMessage("c1", "u1", "member", "   ")).rejects.toThrow(/empty/);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("rejects text over the length limit", async () => {
    await expect(postMessage("c1", "u1", "member", "x".repeat(2001))).rejects.toThrow(
      /2000 characters/,
    );
  });

  it("stores the trimmed text with the sender's role", async () => {
    ddbMock.on(PutCommand).resolves({});

    const message = await postMessage("c1", "u1", "leader", "  hello \u{1F44B}  ");

    expect(message.text).toBe("hello \u{1F44B}");
    expect(message.senderRole).toBe("leader");
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
  });
});

describe("listMessagesSince", () => {
  it("queries from the beginning when no cursor is given", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await listMessagesSince("c1");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toMatchObject({ ":prefix": "MESSAGE#" });
  });

  it("queries strictly after the given cursor", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await listMessagesSince("c1", "01ABC");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toMatchObject({ ":since": "MESSAGE#01ABC" });
  });

  it("scopes the cursor query to MESSAGE# items only, excluding sibling item types", async () => {
    // Regression: a chapter's PK also holds METADATA, MEETING#, RECURRENCE,
    // and TOPIC_OVERRIDE# items, several of which sort lexicographically
    // after any MESSAGE# value - `SK > :since` alone would return them too.
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { id: "01BBB", text: "a real message" },
        { PK: "CHAPTER#c1", SK: "METADATA", name: "Chapter One" },
        { PK: "CHAPTER#c1", SK: "MEETING#2026-02-05", date: "2026-02-05" },
      ],
    });

    await listMessagesSince("c1", "01AAA");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.FilterExpression).toBe("begins_with(SK, :prefix)");
    expect(call?.ExpressionAttributeValues).toMatchObject({ ":prefix": "MESSAGE#" });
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
