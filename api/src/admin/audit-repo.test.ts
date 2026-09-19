import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { list, record } from "./audit-repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("record", () => {
  it("writes an entry keyed under the single ADMIN#AUDIT partition", async () => {
    ddbMock.on(PutCommand).resolves({});

    await record("admin1", "chapter.create", "c1");

    const item = ddbMock.commandCalls(PutCommand)[0]?.args[0].input.Item;
    expect(item).toMatchObject({ PK: "ADMIN#AUDIT", actorId: "admin1", action: "chapter.create", target: "c1" });
    expect(item?.SK).toBe(item?.id);
  });
});

describe("list", () => {
  it("queries most-recent-first with the default limit and no cursor", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await list();

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ScanIndexForward).toBe(false);
    expect(call?.Limit).toBe(50);
    expect(call?.KeyConditionExpression).toBe("PK = :pk");
    expect(call?.ExpressionAttributeValues).toEqual({ ":pk": "ADMIN#AUDIT" });
  });

  it("pages before a given cursor with a custom limit", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await list(10, "01ABC");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.Limit).toBe(10);
    expect(call?.KeyConditionExpression).toBe("PK = :pk AND SK < :before");
    expect(call?.ExpressionAttributeValues).toEqual({ ":pk": "ADMIN#AUDIT", ":before": "01ABC" });
  });

  it("returns the last entry's id as the next cursor", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { id: "01BBB", actorId: "a", action: "x", target: "y", at: "" },
        { id: "01AAA", actorId: "a", action: "x", target: "y", at: "" },
      ],
    });

    const page = await list();

    expect(page.nextCursor).toBe("01AAA");
  });

  it("has no next cursor when the page is empty", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const page = await list();
    expect(page.nextCursor).toBeUndefined();
  });
});
