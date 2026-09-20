import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { getProfile, setProfile } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
});

describe("getProfile", () => {
  it("returns undefined when no profile has been set", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await getProfile("u1")).toBeUndefined();
  });
});

describe("setProfile", () => {
  it("sets only the fields given", async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { userId: "u1", displayName: "Alice" } });

    await setProfile("u1", { displayName: "Alice" });

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.UpdateExpression).toBe("SET displayName = :displayName");
    expect(call?.ExpressionAttributeValues).toEqual({ ":displayName": "Alice" });
  });

  it("sets both fields when both are given", async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: {} });

    await setProfile("u1", { displayName: "Alice", profilePictureUrl: "https://x/a.jpg" });

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.UpdateExpression).toBe("SET displayName = :displayName, profilePictureUrl = :profilePictureUrl");
  });

  it("does not write anything when no fields are given", async () => {
    ddbMock.on(GetCommand).resolves({});

    const result = await setProfile("u1", {});

    expect(result).toEqual({ userId: "u1" });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});
