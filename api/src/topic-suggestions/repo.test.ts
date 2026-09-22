import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { createSuggestion, decideSuggestion, getSuggestion, listSuggestions } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("createSuggestion", () => {
  it("creates a pending suggestion with a generated id", async () => {
    ddbMock.on(PutCommand).resolves({});

    const suggestion = await createSuggestion({
      name: "Free Will",
      description: "Do we have it?",
      jumpOffQuestions: null,
      suggestedBy: "u1",
      suggestedByName: "Alice",
    });

    expect(suggestion.status).toBe("pending");
    expect(suggestion.approvedSlug).toBeNull();
    expect(suggestion.id).toBeTruthy();
    const put = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(put?.Item).toMatchObject({ PK: "TOPIC_SUGGESTIONS", SK: suggestion.id });
  });
});

describe("getSuggestion", () => {
  it("returns undefined when not found", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await getSuggestion("nope")).toBeUndefined();
  });
});

describe("listSuggestions", () => {
  it("sorts newest first", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { id: "a", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "b", createdAt: "2026-02-01T00:00:00.000Z" },
      ],
    });

    const result = await listSuggestions();

    expect(result.map((s) => s.id)).toEqual(["b", "a"]);
  });
});

describe("decideSuggestion", () => {
  it("throws when the suggestion doesn't exist", async () => {
    const { ConditionalCheckFailedException } = await import("@aws-sdk/client-dynamodb");
    ddbMock.on(UpdateCommand).rejects(new ConditionalCheckFailedException({ message: "x", $metadata: {} }));

    await expect(decideSuggestion("nope", "rejected", "admin1")).rejects.toThrow();
  });

  it("sets status, decidedBy/decidedAt, and approvedSlug", async () => {
    ddbMock.on(UpdateCommand).resolves({
      Attributes: { id: "s1", status: "approved", approvedSlug: "free-will" },
    });

    const result = await decideSuggestion("s1", "approved", "admin1", "free-will");

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toMatchObject({
      ":status": "approved",
      ":decidedBy": "admin1",
      ":slug": "free-will",
    });
    expect(result.approvedSlug).toBe("free-will");
  });
});
