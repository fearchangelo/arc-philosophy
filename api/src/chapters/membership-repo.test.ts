import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import {
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import {
  banMember,
  getMembership,
  isBanned,
  joinChapter,
  leaveChapter,
  listBanned,
  listLeaderships,
  listMembers,
  seedFakeMembers,
  setRole,
  syncProfileToMemberships,
  unbanMember,
} from "./membership-repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
  // joinChapter/leaveChapter both fire a TransactWriteCommand (via
  // adjustMemberCount) whenever they actually create/remove a membership -
  // defaulted here so tests that aren't specifically about the counter
  // don't each need to stub it just to avoid an unmocked-command error.
  ddbMock.on(TransactWriteCommand).resolves({});
});

describe("joinChapter", () => {
  it("returns the existing membership instead of overwriting it", async () => {
    const existing = {
      chapterId: "c1",
      userId: "u1",
      role: "leader",
      mutedByLeader: false,
      selfMuted: false,
      joinedAt: "2026-01-01T00:00:00.000Z",
    };
    ddbMock.on(GetCommand).resolves({ Item: existing });

    const result = await joinChapter("c1", "u1", "Ignored Name");

    expect(result).toEqual(existing);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("creates a new member-role membership when none exists", async () => {
    ddbMock.on(GetCommand).resolves({});

    const result = await joinChapter("c1", "u2", "Alice");

    expect(result.role).toBe("member");
    expect(result.mutedByLeader).toBe(false);
    expect(result.userName).toBe("Alice");
    expect(result.meetingsAttended).toBe(0);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
  });

  it("stores a profile picture (e.g. from Google federation) when one is given", async () => {
    ddbMock.on(GetCommand).resolves({});

    const result = await joinChapter(
      "c1",
      "u2",
      "Alice",
      "https://lh3.googleusercontent.com/a/abc",
    );

    expect(result.profilePictureUrl).toBe("https://lh3.googleusercontent.com/a/abc");
    const put = ddbMock.commandCalls(PutCommand)[0];
    expect(put.args[0].input.Item).toMatchObject({
      profilePictureUrl: "https://lh3.googleusercontent.com/a/abc",
    });
  });

  it("omits profilePictureUrl entirely when none is given (phone/OTP accounts)", async () => {
    ddbMock.on(GetCommand).resolves({});

    const result = await joinChapter("c1", "u2", "Alice");

    expect(result.profilePictureUrl).toBeUndefined();
    const put = ddbMock.commandCalls(PutCommand)[0];
    expect(put.args[0].input.Item).not.toHaveProperty("profilePictureUrl");
  });

  it("sets GSI2 attributes so listLeaderships can find this membership later", async () => {
    ddbMock.on(GetCommand).resolves({});

    await joinChapter("c1", "u2", "Alice");

    const put = ddbMock.commandCalls(PutCommand)[0];
    expect(put.args[0].input.Item).toMatchObject({
      GSI2PK: "MEMBER#u2",
      GSI2SK: "CHAPTER#c1",
    });
  });

  it("increments the chapter's memberCount when a new membership is created", async () => {
    ddbMock.on(GetCommand).resolves({});

    await joinChapter("c1", "u2", "Alice");

    const transact = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(transact?.TransactItems).toHaveLength(2);
    for (const item of transact?.TransactItems ?? []) {
      expect(item.Update?.UpdateExpression).toBe("ADD memberCount :delta");
      expect(item.Update?.ExpressionAttributeValues).toEqual({ ":delta": 1 });
    }
  });

  it("does not touch memberCount when the membership already existed", async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { chapterId: "c1", userId: "u1", role: "member", joinedAt: "x" },
    });

    await joinChapter("c1", "u1", "Ignored Name");

    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });

  it("refuses to rejoin someone who was banned from this chapter", async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({}) // getMembership -> not currently a member
      .resolvesOnce({ Item: { chapterId: "c1", userId: "u2", userName: "Bob" } }); // isBanned -> banned

    await expect(joinChapter("c1", "u2", "Bob")).rejects.toThrow(/removed from this chapter/);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });
});

describe("leaveChapter", () => {
  it("deletes the membership item for this chapter and user", async () => {
    ddbMock.on(DeleteCommand).resolves({ Attributes: { chapterId: "c1", userId: "u1" } });

    await leaveChapter("c1", "u1");

    const del = ddbMock.commandCalls(DeleteCommand)[0];
    expect(del.args[0].input.Key).toEqual({ PK: "CHAPTER#c1", SK: "MEMBER#u1" });
    expect(del.args[0].input.ReturnValues).toBe("ALL_OLD");
  });

  it("decrements the chapter's memberCount when a membership actually existed", async () => {
    ddbMock.on(DeleteCommand).resolves({ Attributes: { chapterId: "c1", userId: "u1" } });

    await leaveChapter("c1", "u1");

    const transact = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(transact?.TransactItems).toHaveLength(2);
    for (const item of transact?.TransactItems ?? []) {
      expect(item.Update?.ExpressionAttributeValues).toEqual({ ":delta": -1 });
    }
  });

  it("does not decrement memberCount when there was no membership to delete (e.g. leaving twice)", async () => {
    ddbMock.on(DeleteCommand).resolves({});

    await leaveChapter("c1", "u1");

    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });
});

describe("setRole", () => {
  it("throws if the user is not already a member", async () => {
    ddbMock.on(GetCommand).resolves({});

    await expect(setRole("c1", "u1", "leader")).rejects.toThrow(/not a member/);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it("updates the role when the membership exists", async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        chapterId: "c1",
        userId: "u1",
        role: "member",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "2026-01-01T00:00:00.000Z",
      },
    });

    const result = await setRole("c1", "u1", "leader");

    expect(result.role).toBe("leader");
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(1);
  });
});

describe("getMembership", () => {
  it("returns undefined when there is no item", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await getMembership("c1", "u1")).toBeUndefined();
  });
});

describe("listLeaderships", () => {
  it("queries GSI2 for this user and returns only leader memberships", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          chapterId: "c1",
          userId: "u1",
          role: "leader",
          mutedByLeader: false,
          selfMuted: false,
          joinedAt: "x",
        },
      ],
    });

    const result = await listLeaderships("u1");

    expect(result).toHaveLength(1);
    expect(result[0].chapterId).toBe("c1");
    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.IndexName).toBe("GSI2");
    expect(call?.ExpressionAttributeValues).toMatchObject({
      ":pk": "MEMBER#u1",
      ":leader": "leader",
    });
  });

  it("returns an empty array when the user leads nothing", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    expect(await listLeaderships("u1")).toEqual([]);
  });
});

describe("listMembers", () => {
  it("queries the base table for every MEMBER# item under this chapter", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [{ chapterId: "c1", userId: "u1", userName: "Alice", role: "member" }],
    });

    const result = await listMembers("c1");

    expect(result).toEqual([{ chapterId: "c1", userId: "u1", userName: "Alice", role: "member" }]);
    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toEqual({ ":pk": "CHAPTER#c1", ":prefix": "MEMBER#" });
  });
});

describe("seedFakeMembers", () => {
  it("writes one PutRequest per member via BatchWriteCommand", async () => {
    ddbMock.on(BatchWriteCommand).resolves({});

    await seedFakeMembers("c1", [
      {
        userId: "fake-1",
        userName: "Alice Smith",
        joinedAt: "2025-01-01T00:00:00.000Z",
        meetingsAttended: 3,
      },
      {
        userId: "fake-2",
        userName: "Bob Jones",
        joinedAt: "2025-02-01T00:00:00.000Z",
        meetingsAttended: 0,
      },
    ]);

    const call = ddbMock.commandCalls(BatchWriteCommand)[0]?.args[0].input;
    const items = Object.values(call?.RequestItems ?? {})[0];
    expect(items).toHaveLength(2);
    expect(items?.[0]?.PutRequest?.Item).toMatchObject({
      PK: "CHAPTER#c1",
      SK: "MEMBER#fake-1",
      GSI2PK: "MEMBER#fake-1",
      GSI2SK: "CHAPTER#c1",
      userName: "Alice Smith",
      role: "member",
    });
  });

  it("chunks into multiple BatchWriteCommand calls above 25 members", async () => {
    ddbMock.on(BatchWriteCommand).resolves({});

    const members = Array.from({ length: 30 }, (_, i) => ({
      userId: `fake-${i}`,
      userName: `Person ${i}`,
      joinedAt: "2025-01-01T00:00:00.000Z",
      meetingsAttended: 0,
    }));
    await seedFakeMembers("c1", members);

    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(2);
  });
});

describe("syncProfileToMemberships", () => {
  it("updates userName and profilePictureUrl on every chapter this user belongs to", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { chapterId: "c1", userId: "u1" },
        { chapterId: "c2", userId: "u1" },
      ],
    });
    ddbMock.on(UpdateCommand).resolves({});

    await syncProfileToMemberships("u1", {
      userName: "Alice",
      profilePictureUrl: "https://x/a.jpg",
    });

    const calls = ddbMock.commandCalls(UpdateCommand);
    expect(calls).toHaveLength(2);
    expect(calls[0].args[0].input.Key).toEqual({ PK: "CHAPTER#c1", SK: "MEMBER#u1" });
    expect(calls[0].args[0].input.UpdateExpression).toBe(
      "SET userName = :userName, profilePictureUrl = :profilePictureUrl",
    );
    expect(calls[1].args[0].input.Key).toEqual({ PK: "CHAPTER#c2", SK: "MEMBER#u1" });
  });

  it("only sets the field(s) actually given", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [{ chapterId: "c1", userId: "u1" }] });
    ddbMock.on(UpdateCommand).resolves({});

    await syncProfileToMemberships("u1", { userName: "Alice" });

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.UpdateExpression).toBe("SET userName = :userName");
    expect(call?.ExpressionAttributeValues).toEqual({ ":userName": "Alice" });
  });

  it("does nothing (no Query, no Update) when neither field is given", async () => {
    await syncProfileToMemberships("u1", {});

    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});

describe("banMember", () => {
  it("deletes the membership, decrements memberCount, and writes a ban record", async () => {
    ddbMock.on(DeleteCommand).resolves({ Attributes: { chapterId: "c1", userId: "u2" } });
    ddbMock.on(PutCommand).resolves({});

    await banMember("c1", "u2", "Bob", "leader1", "Repeated harassment");

    const del = ddbMock.commandCalls(DeleteCommand)[0]?.args[0].input;
    expect(del?.Key).toEqual({ PK: "CHAPTER#c1", SK: "MEMBER#u2" });
    const transact = ddbMock.commandCalls(TransactWriteCommand)[0]?.args[0].input;
    expect(transact?.TransactItems?.[0]?.Update?.ExpressionAttributeValues).toEqual({
      ":delta": -1,
    });
    const put = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(put?.Item).toMatchObject({
      PK: "CHAPTER#c1",
      SK: "BANNED#u2",
      userName: "Bob",
      bannedBy: "leader1",
      reason: "Repeated harassment",
    });
  });

  it("still writes a ban record when the person wasn't currently a member", async () => {
    ddbMock.on(DeleteCommand).resolves({}); // no Attributes - nothing existed to delete
    ddbMock.on(PutCommand).resolves({});

    await banMember("c1", "u2", "Bob", "leader1", null);

    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0); // memberCount untouched
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1); // ban record still written
  });
});

describe("unbanMember", () => {
  it("deletes the ban record", async () => {
    ddbMock.on(DeleteCommand).resolves({});

    await unbanMember("c1", "u2");

    const del = ddbMock.commandCalls(DeleteCommand)[0]?.args[0].input;
    expect(del?.Key).toEqual({ PK: "CHAPTER#c1", SK: "BANNED#u2" });
  });
});

describe("isBanned", () => {
  it("is true when a ban record exists", async () => {
    ddbMock.on(GetCommand).resolves({ Item: { chapterId: "c1", userId: "u2" } });
    expect(await isBanned("c1", "u2")).toBe(true);
  });

  it("is false when no ban record exists", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await isBanned("c1", "u2")).toBe(false);
  });
});

describe("listBanned", () => {
  it("queries the BANNED# prefix under the chapter", async () => {
    ddbMock
      .on(QueryCommand)
      .resolves({ Items: [{ chapterId: "c1", userId: "u2", userName: "Bob" }] });

    const result = await listBanned("c1");

    expect(result).toHaveLength(1);
    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toEqual({ ":pk": "CHAPTER#c1", ":prefix": "BANNED#" });
  });
});
