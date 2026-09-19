import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import { getMembership, joinChapter, setRole } from "./membership-repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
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

    const result = await joinChapter("c1", "u1");

    expect(result).toEqual(existing);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("creates a new member-role membership when none exists", async () => {
    ddbMock.on(GetCommand).resolves({});

    const result = await joinChapter("c1", "u2");

    expect(result.role).toBe("member");
    expect(result.mutedByLeader).toBe(false);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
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
