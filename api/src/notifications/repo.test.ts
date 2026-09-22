import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { createNotification, deleteNotification, listNotifications, markRead } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("createNotification", () => {
  it("creates a notification with a generated id when no idempotencyId is given", async () => {
    ddbMock.on(PutCommand).resolves({});

    const result = await createNotification({
      userId: "u1",
      type: "role_elevated",
      title: "You're now a Leader",
    });

    expect(result?.id).toBeTruthy();
    expect(result?.read).toBe(false);
    expect(result?.body).toBeNull();
    const call = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(call?.Item?.SK).toBe(`NOTIFICATION#${result?.id}`);
  });

  it("uses idempotencyId as the id and SK when given", async () => {
    ddbMock.on(PutCommand).resolves({});

    const result = await createNotification({
      userId: "u1",
      type: "meeting_reminder",
      title: "Your group is meeting this week",
      idempotencyId: "meeting-reminder-chapter1-2026-09-24",
    });

    expect(result?.id).toBe("meeting-reminder-chapter1-2026-09-24");
    const call = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(call?.Item?.PK).toBe("USER#u1");
    expect(call?.Item?.SK).toBe("NOTIFICATION#meeting-reminder-chapter1-2026-09-24");
  });

  it("returns null and creates nothing on a repeat idempotencyId", async () => {
    ddbMock
      .on(PutCommand)
      .rejects(new ConditionalCheckFailedException({ message: "exists", $metadata: {} }));

    const result = await createNotification({
      userId: "u1",
      type: "meeting_reminder",
      title: "Your group is meeting this week",
      idempotencyId: "meeting-reminder-chapter1-2026-09-24",
    });

    expect(result).toBeNull();
  });
});

describe("listNotifications", () => {
  it("returns newest first", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { id: "a", userId: "u1", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "b", userId: "u1", createdAt: "2026-01-03T00:00:00.000Z" },
        { id: "c", userId: "u1", createdAt: "2026-01-02T00:00:00.000Z" },
      ],
    });

    const result = await listNotifications("u1");

    expect(result.map((n) => n.id)).toEqual(["b", "c", "a"]);
  });
});

describe("markRead", () => {
  it("sets read to true on the caller's own notification", async () => {
    ddbMock.on(UpdateCommand).resolves({});

    await markRead("u1", "abc");

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.Key).toEqual({ PK: "USER#u1", SK: "NOTIFICATION#abc" });
    expect(call?.ExpressionAttributeValues).toEqual({ ":true": true });
  });

  it("propagates a not-found error when the notification doesn't exist", async () => {
    ddbMock
      .on(UpdateCommand)
      .rejects(new ConditionalCheckFailedException({ message: "missing", $metadata: {} }));

    await expect(markRead("u1", "missing")).rejects.toThrow();
  });
});

describe("deleteNotification", () => {
  it("deletes by the caller's own key", async () => {
    ddbMock.on(DeleteCommand).resolves({});

    await deleteNotification("u1", "abc");

    const call = ddbMock.commandCalls(DeleteCommand)[0]?.args[0].input;
    expect(call?.Key).toEqual({ PK: "USER#u1", SK: "NOTIFICATION#abc" });
  });
});
