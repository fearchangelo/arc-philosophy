import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import {
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  ListUsersInGroupCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { findUserByEmail, listAllUsers, setAdminStatus } from "./users-repo.js";

const cognitoMock = mockClient(CognitoIdentityProviderClient);
const ddbMock = mockClient(ddb);

beforeEach(() => {
  cognitoMock.reset();
  // listAllUsers looks up each user's chapter memberships via GSI2, and
  // their saved profile (firstName/lastName/email - see its own comment)
  // via a GetItem - both defaulted to "none" so tests that aren't
  // specifically about either don't each need to stub them.
  ddbMock.reset();
  ddbMock.on(QueryCommand).resolves({ Items: [] });
  ddbMock.on(GetCommand).resolves({});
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

describe("listAllUsers", () => {
  it("marks a user as Admin only if they're in the Admins group", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Attributes: [
            { Name: "sub", Value: "u1" },
            { Name: "email", Value: "admin@example.com" },
          ],
          UserCreateDate: new Date("2026-01-01T00:00:00.000Z"),
        },
        {
          Attributes: [
            { Name: "sub", Value: "u2" },
            { Name: "email", Value: "member@example.com" },
          ],
          UserCreateDate: new Date("2026-01-02T00:00:00.000Z"),
        },
      ],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({
      Users: [{ Attributes: [{ Name: "sub", Value: "u1" }] }],
    });

    const result = await listAllUsers();

    expect(result.find((u) => u.sub === "u1")?.isAdmin).toBe(true);
    expect(result.find((u) => u.sub === "u2")?.isAdmin).toBe(false);
  });

  it("prefers given+family name over email for displayName", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Attributes: [
            { Name: "sub", Value: "u1" },
            { Name: "email", Value: "person@example.com" },
            { Name: "given_name", Value: "Alice" },
            { Name: "family_name", Value: "Smith" },
          ],
        },
      ],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({ Users: [] });

    const result = await listAllUsers();

    expect(result[0].displayName).toBe("Alice Smith");
  });

  it('falls back to phone_number, then "Member", for phone/OTP accounts with no name or email', async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Attributes: [
            { Name: "sub", Value: "u1" },
            { Name: "phone_number", Value: "+15551234567" },
          ],
        },
        { Attributes: [{ Name: "sub", Value: "u2" }] },
      ],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({ Users: [] });

    const result = await listAllUsers();

    expect(result.find((u) => u.sub === "u1")?.displayName).toBe("+15551234567");
    expect(result.find((u) => u.sub === "u2")?.displayName).toBe("Member");
  });

  it("treats a phone/OTP account's synthetic @phone.invalid email as no email at all", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Attributes: [
            { Name: "sub", Value: "u1" },
            { Name: "email", Value: "abc-123@phone.invalid" },
            { Name: "phone_number", Value: "+15551234567" },
          ],
        },
      ],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({ Users: [] });

    const result = await listAllUsers();

    expect(result[0].displayName).toBe("+15551234567");
    expect(result[0].email).toBe("");
  });

  it("reads phone_number as its own field, separate from the placeholder email", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Attributes: [
            { Name: "sub", Value: "u1" },
            { Name: "phone_number", Value: "+15551234567" },
          ],
        },
      ],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({ Users: [] });

    const result = await listAllUsers();

    expect(result[0].phone).toBe("+15551234567");
  });

  it("gives a Google-federated account (no phone_number attribute) an empty phone", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Attributes: [
            { Name: "sub", Value: "u1" },
            { Name: "email", Value: "a@x.com" },
          ],
        },
      ],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({ Users: [] });

    const result = await listAllUsers();

    expect(result[0].phone).toBe("");
  });

  it("prefers a saved UserProfile's displayName/email over Cognito's own attributes - the only place a phone account's real name/email live", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          Attributes: [
            { Name: "sub", Value: "u1" },
            { Name: "phone_number", Value: "+15551234567" },
            { Name: "email", Value: "abc-123@phone.invalid" },
          ],
        },
      ],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({ Users: [] });
    ddbMock.on(GetCommand).resolves({
      Item: {
        userId: "u1",
        firstName: "Alice",
        lastName: "Doe",
        displayName: "Alice Doe",
        email: "alice@x.com",
      },
    });

    const result = await listAllUsers();

    expect(result[0].displayName).toBe("Alice Doe");
    expect(result[0].email).toBe("alice@x.com");
    expect(result[0].phone).toBe("+15551234567");
  });

  it("pages through ListUsersCommand and ListUsersInGroupCommand until their tokens run out", async () => {
    cognitoMock
      .on(ListUsersCommand)
      .resolvesOnce({
        Users: [{ Attributes: [{ Name: "sub", Value: "u1" }] }],
        PaginationToken: "page2",
      })
      .resolvesOnce({ Users: [{ Attributes: [{ Name: "sub", Value: "u2" }] }] });
    cognitoMock
      .on(ListUsersInGroupCommand)
      .resolvesOnce({ Users: [], NextToken: "page2" })
      .resolvesOnce({ Users: [] });

    const result = await listAllUsers();

    expect(result).toHaveLength(2);
    expect(cognitoMock.commandCalls(ListUsersCommand)).toHaveLength(2);
    expect(cognitoMock.commandCalls(ListUsersInGroupCommand)).toHaveLength(2);
  });

  it("includes chapterIds, isLeader, and a summed meetingsAttended from that user's memberships", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [{ Attributes: [{ Name: "sub", Value: "u1" }] }],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({ Users: [] });
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { chapterId: "c1", userId: "u1", role: "member", meetingsAttended: 3 },
        { chapterId: "c2", userId: "u1", role: "leader", meetingsAttended: 5 },
      ],
    });

    const result = await listAllUsers();

    expect(result[0].chapterIds).toEqual(["c1", "c2"]);
    expect(result[0].isLeader).toBe(true);
    expect(result[0].leaderChapterIds).toEqual(["c2"]);
    expect(result[0].meetingsAttended).toBe(8);
  });

  it("gives a user with no chapters an empty chapterIds and zero meetingsAttended", async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [{ Attributes: [{ Name: "sub", Value: "u1" }] }],
    });
    cognitoMock.on(ListUsersInGroupCommand).resolves({ Users: [] });
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const result = await listAllUsers();

    expect(result[0].chapterIds).toEqual([]);
    expect(result[0].isLeader).toBe(false);
    expect(result[0].meetingsAttended).toBe(0);
  });
});

describe("setAdminStatus", () => {
  it("resolves sub to the real Cognito Username before adding to the Admins group", async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [{ Username: "Google_12345" }] });
    cognitoMock.on(AdminAddUserToGroupCommand).resolves({});

    await setAdminStatus("u1", true);

    const call = cognitoMock.commandCalls(AdminAddUserToGroupCommand)[0]?.args[0].input;
    expect(call?.Username).toBe("Google_12345");
    expect(call?.GroupName).toBe("Admins");
  });

  it("removes from the Admins group when isAdmin is false", async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [{ Username: "Google_12345" }] });
    cognitoMock.on(AdminRemoveUserFromGroupCommand).resolves({});

    await setAdminStatus("u1", false);

    expect(cognitoMock.commandCalls(AdminAddUserToGroupCommand)).toHaveLength(0);
    expect(cognitoMock.commandCalls(AdminRemoveUserFromGroupCommand)).toHaveLength(1);
  });

  it("throws when no Cognito user matches that sub", async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [] });

    await expect(setAdminStatus("missing", true)).rejects.toThrow(/No Cognito user found/);
  });
});
