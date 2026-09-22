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
  it("sets firstName/lastName and derives displayName from them", async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { userId: "u1", displayName: "Alice Doe" } });

    await setProfile("u1", { firstName: "Alice", lastName: "Doe" });

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.UpdateExpression).toBe(
      "SET firstName = :firstName, lastName = :lastName, displayName = :displayName",
    );
    expect(call?.ExpressionAttributeValues).toEqual({
      ":firstName": "Alice",
      ":lastName": "Doe",
      ":displayName": "Alice Doe",
    });
  });

  it("fills in the other name half from the existing profile when only one of firstName/lastName is given", async () => {
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { userId: "u1", firstName: "Alice", lastName: "Doe" } });
    ddbMock.on(UpdateCommand).resolves({ Attributes: {} });

    await setProfile("u1", { firstName: "Alicia" });

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toEqual({
      ":firstName": "Alicia",
      ":lastName": "Doe",
      ":displayName": "Alicia Doe",
    });
  });

  it("sets email and profilePictureUrl independently of name fields", async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: {} });

    await setProfile("u1", { email: "a@x.com", profilePictureUrl: "https://x/a.jpg" });

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.UpdateExpression).toBe(
      "SET email = :email, profilePictureUrl = :profilePictureUrl",
    );
    expect(call?.ExpressionAttributeValues).toEqual({
      ":email": "a@x.com",
      ":profilePictureUrl": "https://x/a.jpg",
    });
  });

  it("does not write anything when no fields are given", async () => {
    ddbMock.on(GetCommand).resolves({});

    const result = await setProfile("u1", {});

    expect(result).toEqual({ userId: "u1" });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});
