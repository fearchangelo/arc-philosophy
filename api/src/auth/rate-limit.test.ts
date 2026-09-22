import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { checkRateLimit } from "./rate-limit.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("checkRateLimit", () => {
  it("allows the request and records it when under the limit", async () => {
    ddbMock.on(QueryCommand).resolves({ Count: 1 });
    ddbMock.on(PutCommand).resolves({});

    const allowed = await checkRateLimit("phone#+14155552671", 3);

    expect(allowed).toBe(true);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
    const putInput = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(putInput?.Item?.PK).toBe("RATE_LIMIT#phone#+14155552671");
    expect(String(putInput?.Item?.SK)).toMatch(/^REQ#\d+#/);
    expect(putInput?.Item?.ttl).toBeGreaterThan(Date.now() / 1000);
  });

  it("rejects and writes nothing once at the limit", async () => {
    ddbMock.on(QueryCommand).resolves({ Count: 3 });

    const allowed = await checkRateLimit("phone#+14155552671", 3);

    expect(allowed).toBe(false);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("only counts requests within the trailing window", async () => {
    ddbMock.on(QueryCommand).resolves({ Count: 0 });
    ddbMock.on(PutCommand).resolves({});

    await checkRateLimit("ip#1.2.3.4", 10);

    const queryInput = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(queryInput?.KeyConditionExpression).toBe("PK = :pk AND SK > :windowStart");
    expect(queryInput?.ExpressionAttributeValues?.[":pk"]).toBe("RATE_LIMIT#ip#1.2.3.4");
  });
});
