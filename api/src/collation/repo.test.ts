import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "../lib/dynamo.js";
import * as meetingsRepo from "../meetings/repo.js";
import { generateCollation, getCollation } from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
  vi.restoreAllMocks();
});

describe("generateCollation", () => {
  it("keeps only meetings with a photo, and queries the Monday-Sunday span containing `now`", async () => {
    const spy = vi.spyOn(meetingsRepo, "listMeetingsInRange").mockResolvedValue([
      {
        chapterId: "c1",
        date: "2026-02-05",
        time: "19:00",
        address: "a",
        source: "recurring",
        attendanceCount: 10,
        photoUrl: "https://x/c1.jpg",
        topic: null,
        instructions: null,
        status: "scheduled",
        createdAt: "",
      },
      {
        chapterId: "c2",
        date: "2026-02-06",
        time: "19:00",
        address: "b",
        source: "manual",
        attendanceCount: 5,
        photoUrl: null, // no photo posted
        topic: null,
        instructions: null,
        status: "scheduled",
        createdAt: "",
      },
    ]);
    ddbMock.on(PutCommand).resolves({});

    // 2026-02-05 is a Thursday, so its Mon-Sun week is 2026-02-02..2026-02-08.
    const collation = await generateCollation(new Date("2026-02-05T12:00:00Z"));

    expect(spy).toHaveBeenCalledWith("2026-02-02", "2026-02-08");
    expect(collation.weekId).toBe("2026-W06");
    expect(collation.photos).toEqual([
      { chapterId: "c1", date: "2026-02-05", photoUrl: "https://x/c1.jpg" },
    ]);
  });
});

describe("getCollation", () => {
  it("returns undefined when nothing has been generated for that week", async () => {
    ddbMock.on(GetCommand).resolves({});
    expect(await getCollation("2026-W06")).toBeUndefined();
  });
});
