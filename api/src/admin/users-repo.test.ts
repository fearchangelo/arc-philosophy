import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { CognitoIdentityProviderClient, ListUsersCommand } from "@aws-sdk/client-cognito-identity-provider";
import { findUserByEmail } from "./users-repo.js";

const cognitoMock = mockClient(CognitoIdentityProviderClient);

beforeEach(() => {
  cognitoMock.reset();
});

describe("findUserByEmail", () => {
  it("returns undefined when no user matches", async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [] });
    expect(await findUserByEmail("nobody@example.com")).toBeUndefined();
  });

  it("filters by exact email and limits to one result", async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [] });

    await findUserByEmail("person@example.com");

    const call = cognitoMock.commandCalls(ListUsersCommand)[0]?.args[0].input;
    expect(call?.Filter).toBe('email = "person@example.com"');
    expect(call?.Limit).toBe(1);
  });

  it("returns the sub and email from the matched user's attributes", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Attributes: [
            { Name: "sub", Value: "abc-123" },
            { Name: "email", Value: "person@example.com" },
          ],
        },
      ],
    });

    expect(await findUserByEmail("person@example.com")).toEqual({
      sub: "abc-123",
      email: "person@example.com",
    });
  });

  it("returns undefined if the matched user is missing a sub or email attribute", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [{ Attributes: [{ Name: "email", Value: "person@example.com" }] }],
    });

    expect(await findUserByEmail("person@example.com")).toBeUndefined();
  });
});
