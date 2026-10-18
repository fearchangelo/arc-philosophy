import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { createReport, listReports, resolveReport } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("createReport", () => {
  it("creates an open report keyed under the chapter", async () => {
    ddbMock.on(PutCommand).resolves({});

    const report = await createReport({
      chapterId: "c1",
      reportedUserId: "u2",
      reportedUserName: "Bob",
      reportedBy: "u1",
      reportedByName: "Alice",
      reason: "Harassment in chat",
    });

    expect(report.status).toBe("open");
    expect(report.resolvedAt).toBeNull();
    const put = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(put?.Item).toMatchObject({ PK: "CHAPTER#c1", SK: `REPORT#${report.id}` });
  });
});

describe("listReports", () => {
  it("sorts newest first, scoped to the chapter", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { id: "a", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "b", createdAt: "2026-02-01T00:00:00.000Z" },
      ],
    });

    const result = await listReports("c1");

    expect(result.map((r) => r.id)).toEqual(["b", "a"]);
    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toMatchObject({
      ":pk": "CHAPTER#c1",
      ":prefix": "REPORT#",
    });
  });
});

describe("resolveReport", () => {
  it("sets status to resolved with resolvedBy/resolvedAt", async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { id: "r1", status: "resolved" } });

    const result = await resolveReport("c1", "r1", "admin1");

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toMatchObject({
      ":status": "resolved",
      ":resolvedBy": "admin1",
    });
    expect(result.status).toBe("resolved");
  });
});
