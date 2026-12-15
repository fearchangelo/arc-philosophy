import { beforeEach, describe, expect, it } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  BatchWriteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import {
  cancelMeeting,
  clearLeaderCache,
  countRsvps,
  createManualMeeting,
  deleteMeetings,
  getMeetingOrVirtual,
  getRsvp,
  listMeetingSiblingsInRange,
  listMeetingsInRange,
  listPastMeetings,
  listPendingReports,
  listRsvps,
  listUpcomingMeetings,
  listVirtualOccurrencesInRange,
  moveMeeting,
  reportAttendance,
  rsvp,
  updateMeetingDetails,
} from "./repo.js";

const ddbMock = mockClient(ddb);

beforeEach(() => {
  ddbMock.reset();
  clearLeaderCache();
});

describe("createManualMeeting", () => {
  it("throws if a meeting already exists for that date", async () => {
    ddbMock.on(GetCommand).resolves({ Item: { chapterId: "c1", date: "2026-02-05" } });
    await expect(createManualMeeting("c1", "2026-02-05", "19:00", "123 Main St")).rejects.toThrow(
      /already exists/,
    );
  });

  it("creates a manual meeting when the date is free", async () => {
    ddbMock.on(GetCommand).resolves({});
    ddbMock.on(PutCommand).resolves({});

    const meeting = await createManualMeeting("c1", "2026-02-05", "19:00", "123 Main St");

    expect(meeting.source).toBe("manual");
    expect(meeting.attendanceCount).toBeNull();
    const put = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    expect(put?.Item).toMatchObject({ GSI1PK: "MEETING", GSI1SK: "2026-02-05#c1" });
  });

  it("replaces a canceled meeting on that date instead of throwing", async () => {
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", date: "2026-02-05", status: "canceled" } });
    ddbMock.on(PutCommand).resolves({});

    const meeting = await createManualMeeting("c1", "2026-02-05", "19:00", "123 Main St");

    expect(meeting.status).toBe("scheduled");
    const put = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    // No ConditionExpression - a canceled meeting's PK already exists, so
    // the default attribute_not_exists guard would otherwise reject this
    // write and silently hand back the canceled item instead.
    expect(put?.ConditionExpression).toBeUndefined();
  });
});

describe("listMeetingsInRange", () => {
  it("queries GSI1 with an inclusive date-bounded key range", async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await listMeetingsInRange("2026-02-01", "2026-02-28");

    const call = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    expect(call?.IndexName).toBe("GSI1");
    expect(call?.ExpressionAttributeValues).toMatchObject({
      ":pk": "MEETING",
      ":from": "2026-02-01#",
      ":to": "2026-02-28#~",
    });
  });
});

describe("rsvp", () => {
  it("throws when there is no meeting and no matching recurrence", async () => {
    ddbMock.on(GetCommand).resolves({}); // no meeting, no recurrence
    await expect(rsvp("c1", "2026-02-05", "u1")).rejects.toThrow(/No meeting scheduled/);
  });

  it("materializes a recurring occurrence before writing the RSVP", async () => {
    // 2026-02-05 is a Thursday (day 4).
    ddbMock
      .on(GetCommand)
      .resolvesOnce({}) // getMeeting -> none yet
      .resolvesOnce({
        Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "123 Main St" },
      }); // getRecurrence
    ddbMock.on(PutCommand).resolves({});

    await rsvp("c1", "2026-02-05", "u1");

    const puts = ddbMock.commandCalls(PutCommand);
    expect(puts).toHaveLength(2); // materialized meeting + rsvp item
    expect(puts[0].args[0].input.Item).toMatchObject({ source: "recurring" });
  });

  it("does not materialize when a meeting already exists", async () => {
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", date: "2026-02-05", source: "manual" } });
    ddbMock.on(PutCommand).resolves({});

    await rsvp("c1", "2026-02-05", "u1");

    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1); // just the rsvp
  });

  it("does not overwrite a meeting materialized by a concurrent call that won the race", async () => {
    // Regression: getMeeting sees nothing, getRecurrence matches, but by
    // the time this call's Put runs, someone else's concurrent
    // reportAttendance()/rsvp() has already materialized the same date.
    ddbMock
      .on(GetCommand)
      .resolvesOnce({}) // getMeeting -> none yet (this caller's check)
      .resolvesOnce({
        Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "123 Main St" },
      }) // getRecurrence
      .resolvesOnce({
        Item: {
          chapterId: "c1",
          date: "2026-02-05",
          time: "19:00",
          address: "123 Main St",
          source: "recurring",
          attendanceCount: 12, // the concurrent winner's already-recorded figure
          photoUrl: null,
        },
      }); // re-fetch after losing the race
    ddbMock
      .on(PutCommand)
      .rejectsOnce(new ConditionalCheckFailedException({ message: "exists", $metadata: {} }))
      .resolves({}); // the rsvp item write that follows

    await rsvp("c1", "2026-02-05", "u1");

    // The meeting Put was attempted (and lost the race) but never
    // succeeded in overwriting attendanceCount - only the rsvp item Put
    // that follows should have actually gone through unconditionally.
    const puts = ddbMock.commandCalls(PutCommand);
    expect(puts).toHaveLength(2);
    expect(puts[1].args[0].input.Item).toMatchObject({ userId: "u1" });
  });
});

describe("getMeetingOrVirtual", () => {
  it("returns the materialized meeting, marked materialized: true, without touching the recurrence rule", async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        chapterId: "c1",
        date: "2026-02-05",
        time: "19:00",
        address: "123 Main St",
        source: "manual",
      },
    });

    const meeting = await getMeetingOrVirtual("c1", "2026-02-05");

    expect(meeting).toMatchObject({ source: "manual", materialized: true });
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(1); // getMeeting only
  });

  it("returns a virtual occurrence when no meeting exists but the date matches the recurrence rule", async () => {
    // 2026-02-05 is a Thursday (day 4).
    ddbMock
      .on(GetCommand)
      .resolvesOnce({}) // getMeeting -> none
      .resolvesOnce({
        Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "123 Main St" },
      }); // getRecurrence

    const meeting = await getMeetingOrVirtual("c1", "2026-02-05");

    expect(meeting).toEqual({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      address: "123 Main St",
      instructions: null,
      source: "recurring",
      materialized: false,
      status: "scheduled",
    });
  });

  it("returns undefined when there's no meeting and no matching recurrence, and never writes anything", async () => {
    ddbMock.on(GetCommand).resolves({});

    const meeting = await getMeetingOrVirtual("c1", "2026-02-05");

    expect(meeting).toBeUndefined();
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });
});

describe("reportAttendance", () => {
  it("sets attendanceCount and photoUrl on the meeting", async () => {
    ddbMock.on(GetCommand).resolves({ Item: { chapterId: "c1", date: "2026-02-05" } });
    ddbMock.on(UpdateCommand).resolves({
      Attributes: {
        chapterId: "c1",
        date: "2026-02-05",
        attendanceCount: 12,
        photoUrl: "https://x",
      },
    });

    const result = await reportAttendance("c1", "2026-02-05", {
      attendanceCount: 12,
      photoUrl: "https://x",
    });

    expect(result.attendanceCount).toBe(12);
    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toMatchObject({
      ":count": 12,
      ":photoUrl": "https://x",
    });
  });
});

describe("listPendingReports", () => {
  it("returns recent past meetings missing attendance (the photo is optional), including never-materialized recurring dates on/after the rule's startDate, skipping canceled and fully-reported ones", async () => {
    // 2026-01-15 is a Thursday; window is 2026-01-01 .. 2026-01-14.
    const now = new Date("2026-01-15T12:00:00Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [
        // fully reported -> not pending
        {
          chapterId: "c1",
          date: "2026-01-08",
          time: "19:00",
          source: "recurring",
          attendanceCount: 9,
          photoUrl: "p",
        },
        // attendance in, photo missing -> not pending (photo is optional)
        {
          chapterId: "c1",
          date: "2026-01-11",
          time: "19:00",
          source: "manual",
          attendanceCount: 4,
          photoUrl: null,
        },
        // photo in, attendance missing -> pending
        {
          chapterId: "c1",
          date: "2026-01-12",
          time: "19:00",
          source: "manual",
          attendanceCount: null,
          photoUrl: "p",
        },
        // canceled -> never pending
        {
          chapterId: "c1",
          date: "2026-01-13",
          time: "19:00",
          source: "manual",
          attendanceCount: null,
          photoUrl: null,
          status: "canceled",
        },
      ],
    });
    ddbMock.on(GetCommand).resolves({
      Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "x", startDate: "2026-01-02" },
    });

    const result = await listPendingReports("c1", "UTC", 14, now);

    // 2026-01-01 is before startDate; 2026-01-08 is reported; 2026-01-15's
    // 19:00 hasn't happened yet by noon that day (not past yet).
    expect(result.map((m) => [m.date, m.materialized])).toEqual([["2026-01-12", true]]);
  });

  it("includes a recurring date nobody RSVP'd to (no item at all)", async () => {
    const now = new Date("2026-01-15T12:00:00Z");
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "x" } });

    const result = await listPendingReports("c1", "UTC", 14, now);

    expect(result.map((m) => [m.date, m.materialized])).toEqual([
      ["2026-01-08", false],
      ["2026-01-01", false],
    ]);
  });

  it("respects the chapter's own timezone at the start-of-window boundary", async () => {
    // 19:00 in Auckland (UTC+13) on 2026-01-15 is 2026-01-15T06:00Z -
    // already started by 09:00Z, even though it's still "today" there
    // and well before 19:00 UTC.
    const now = new Date("2026-01-15T09:00:00.000Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          chapterId: "c1",
          date: "2026-01-15",
          time: "19:00",
          source: "manual",
          attendanceCount: null,
          photoUrl: null,
        },
      ],
    });
    ddbMock.on(GetCommand).resolves({});

    const result = await listPendingReports("c1", "Pacific/Auckland", 14, now);

    expect(result.map((m) => m.date)).toEqual(["2026-01-15"]);
  });
});

describe("listVirtualOccurrencesInRange", () => {
  it("lists each chapter's recurring dates from today through the range end, skipping materialized dates and chapters without a recurrence", async () => {
    // 2026-01-01 is a Thursday.
    const now = new Date("2026-01-01T00:00:00Z");
    ddbMock
      .on(GetCommand)
      .callsFake((input: { Key: { PK: string } }) =>
        input.Key.PK === "CHAPTER#c1"
          ? { Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "123 Main St" } }
          : {},
      );

    const result = await listVirtualOccurrencesInRange(
      ["c1", "c2"],
      "2025-12-01",
      "2026-01-22",
      new Set(["c1#2026-01-08"]),
      now,
    );

    expect(result.map((m) => `${m.chapterId}#${m.date}`)).toEqual([
      "c1#2026-01-01",
      "c1#2026-01-15",
      "c1#2026-01-22",
    ]);
    expect(result[0]).toMatchObject({ time: "19:00", address: "123 Main St", materialized: false });
  });

  it("returns nothing for a range entirely in the past", async () => {
    const result = await listVirtualOccurrencesInRange(
      ["c1"],
      "2025-11-01",
      "2025-12-01",
      new Set(),
      new Date("2026-01-01T00:00:00Z"),
    );

    expect(result).toEqual([]);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
  });
});

describe("listUpcomingMeetings", () => {
  it("merges materialized meetings with virtual recurring occurrences, deduplicated by date", async () => {
    // 2026-01-01 is a Thursday.
    const now = new Date("2026-01-01T00:00:00Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          chapterId: "c1",
          date: "2026-01-01",
          time: "19:00",
          address: "Old address",
          source: "manual",
        },
      ],
    });
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "123 Main St" } });

    const meetings = await listUpcomingMeetings("c1", "UTC", 10, now);

    // The materialized 2026-01-01 entry should win over its virtual
    // counterpart (same weekday as the recurrence), not appear twice.
    const dates = meetings.map((m) => m.date);
    expect(new Set(dates).size).toBe(dates.length);
    expect(meetings.find((m) => m.date === "2026-01-01")).toMatchObject({
      materialized: true,
      address: "Old address",
    });
    expect(meetings.find((m) => m.date === "2026-01-08")).toMatchObject({
      materialized: false,
      address: "123 Main St",
    });
  });

  it("lists a weekly recurrence 30 weeks ahead by default", async () => {
    // 2026-01-01 is a Thursday.
    const now = new Date("2026-01-01T00:00:00Z");
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "123 Main St" } });

    const dates = (await listUpcomingMeetings("c1", "UTC", undefined, now)).map((m) => m.date);

    expect(dates[0]).toBe("2026-01-01");
    // Today's meeting, then one for each of the next 30 weeks.
    expect(dates).toHaveLength(31);
    expect(dates.at(-1)).toBe("2026-07-30");
  });

  it("stops generating a monthly (every-4-weeks) recurrence's occurrences past the daysAhead cutoff", async () => {
    // 2026-01-01 is a Thursday - a weekly count-based cutoff (the old
    // approach) would generate this rule's next several occurrences
    // regardless of interval, reaching months past any reasonable
    // "upcoming" window; this rule should stop at ~2 months out.
    const now = new Date("2026-01-01T00:00:00Z");
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    ddbMock.on(GetCommand).resolves({
      Item: {
        chapterId: "c1",
        dayOfWeek: 4,
        time: "19:00",
        address: "123 Main St",
        intervalWeeks: 4,
        startDate: "2026-01-01",
      },
    });

    const meetings = await listUpcomingMeetings("c1", "UTC", 60, now);

    const dates = meetings.map((m) => m.date);
    expect(dates).toEqual(["2026-01-01", "2026-01-29", "2026-02-26"]);
    // The next occurrence after that (2026-03-26) is past the 60-day
    // cutoff from 2026-01-01 and must not appear.
    expect(dates).not.toContain("2026-03-26");
  });

  it("drops a materialized meeting once its real start instant has passed, even same UTC calendar date", async () => {
    // 19:00 in Auckland (UTC+13) on 2026-01-01 is 2026-01-01T06:00Z -
    // already passed by "now" below, even though "now" shares the exact
    // same UTC calendar date as the meeting's own stored date (the old
    // date-only check, date >= today, would have kept this as upcoming).
    const now = new Date("2026-01-01T12:00:00.000Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [{ chapterId: "c1", date: "2026-01-01", time: "19:00", source: "manual" }],
    });
    ddbMock.on(GetCommand).resolves({});

    const meetings = await listUpcomingMeetings("c1", "Pacific/Auckland", 10, now);

    expect(meetings).toEqual([]);
  });

  it("keeps a materialized meeting whose date has passed in UTC but whose real start hasn't, in a zone ahead of UTC", async () => {
    // 19:00 in Auckland (UTC+13) on 2026-01-02 is 2026-01-02T06:00Z -
    // still ahead of "now" below, even though "now" is already
    // 2026-01-02 in UTC (just not yet 06:00).
    const now = new Date("2026-01-02T03:00:00.000Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [{ chapterId: "c1", date: "2026-01-02", time: "19:00", source: "manual" }],
    });
    ddbMock.on(GetCommand).resolves({});

    const meetings = await listUpcomingMeetings("c1", "Pacific/Auckland", 10, now);

    expect(meetings.map((m) => m.date)).toEqual(["2026-01-02"]);
  });
});

describe("deleteMeetings", () => {
  it("does nothing for an empty list", async () => {
    const count = await deleteMeetings([]);
    expect(count).toBe(0);
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(0);
  });

  it("sends one BatchWriteCommand for up to 25 items", async () => {
    ddbMock.on(BatchWriteCommand).resolves({});

    const count = await deleteMeetings([
      { chapterId: "c1", date: "2026-01-01" },
      { chapterId: "c2", date: "2026-01-02" },
    ]);

    expect(count).toBe(2);
    const calls = ddbMock.commandCalls(BatchWriteCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input.RequestItems?.[TABLE_NAME]).toEqual([
      { DeleteRequest: { Key: { PK: "CHAPTER#c1", SK: "MEETING#2026-01-01" } } },
      { DeleteRequest: { Key: { PK: "CHAPTER#c2", SK: "MEETING#2026-01-02" } } },
    ]);
  });

  it("chunks into multiple BatchWriteCommands beyond 25 items", async () => {
    ddbMock.on(BatchWriteCommand).resolves({});
    const items = Array.from({ length: 30 }, (_, i) => ({
      chapterId: "c1",
      date: `2026-01-${String(i + 1).padStart(2, "0")}`,
    }));

    const count = await deleteMeetings(items);

    expect(count).toBe(30);
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(2);
  });
});

describe("listPastMeetings", () => {
  it("filters to meetings whose start has already passed, most-recent-first", async () => {
    const now = new Date("2026-03-15T00:00:00Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { chapterId: "c1", date: "2026-03-01", time: "19:00", source: "manual" },
        { chapterId: "c1", date: "2026-02-01", time: "19:00", source: "manual" },
        // Not past yet - must be excluded.
        { chapterId: "c1", date: "2026-03-20", time: "19:00", source: "manual" },
      ],
    });

    const result = await listPastMeetings("c1", "UTC", 20, now);

    expect(result.map((m) => m.date)).toEqual(["2026-03-01", "2026-02-01"]);
  });

  it("caps the result at the given limit", async () => {
    const now = new Date("2026-03-15T00:00:00Z");
    ddbMock.on(QueryCommand).resolves({
      Items: Array.from({ length: 5 }, (_, i) => ({
        chapterId: "c1",
        date: `2026-01-0${i + 1}`,
        time: "19:00",
        source: "manual",
      })),
    });

    const result = await listPastMeetings("c1", "UTC", 2, now);

    expect(result).toHaveLength(2);
  });

  it("excludes a canceled meeting", async () => {
    const now = new Date("2026-03-15T00:00:00Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          chapterId: "c1",
          date: "2026-03-01",
          time: "19:00",
          source: "manual",
          status: "canceled",
        },
        { chapterId: "c1", date: "2026-02-01", time: "19:00", source: "manual" },
      ],
    });

    const result = await listPastMeetings("c1", "UTC", 20, now);

    expect(result.map((m) => m.date)).toEqual(["2026-02-01"]);
  });

  it("treats a meeting as past once its real start instant passes, even on today's UTC calendar date", async () => {
    // 19:00 in Honolulu (UTC-10) on 2026-03-14 is 2026-03-15T05:00Z -
    // already started by "now" below.
    const now = new Date("2026-03-15T06:00:00.000Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [{ chapterId: "c1", date: "2026-03-14", time: "19:00", source: "manual" }],
    });

    const result = await listPastMeetings("c1", "Pacific/Honolulu", 20, now);

    expect(result.map((m) => m.date)).toEqual(["2026-03-14"]);
  });

  it("doesn't treat a meeting as past just because its stored date is in the past in UTC", async () => {
    // 19:00 in Honolulu (UTC-10) on 2026-03-15 is 2026-03-16T05:00Z -
    // still ahead of "now" below, even though "now"'s own UTC calendar
    // date (the 16th) is already past the meeting's stored local date
    // (the 15th) - the exact comparison the old date-only check got wrong.
    const now = new Date("2026-03-16T02:00:00.000Z");
    ddbMock.on(QueryCommand).resolves({
      Items: [{ chapterId: "c1", date: "2026-03-15", time: "19:00", source: "manual" }],
    });

    const result = await listPastMeetings("c1", "Pacific/Honolulu", 20, now);

    expect(result).toEqual([]);
  });
});

describe("Facilitators always count as attending", () => {
  // Leader lookup = a Query on MEMBER# rows; stored RSVPs = a Query on
  // MEETING#<date>#RSVP# - told apart by their SK prefix.
  function mockQueries(leaders: string[], stored: string[]) {
    ddbMock
      .on(QueryCommand)
      .callsFake((input: { ExpressionAttributeValues: Record<string, string> }) =>
        input.ExpressionAttributeValues[":prefix"] === "MEMBER#"
          ? { Items: leaders.map((userId) => ({ userId })) }
          : {
              Items: stored.map((userId) => ({
                chapterId: "c1",
                date: "2026-02-05",
                userId,
                rsvpAt: "t",
              })),
            },
      );
  }

  it("lists stored RSVPs plus every Facilitator, each person once", async () => {
    mockQueries(["lead1", "lead2"], ["member1", "lead1"]);

    const rsvps = await listRsvps("c1", "2026-02-05");

    expect(rsvps.map((r) => [r.userId, r.facilitator ?? false])).toEqual([
      ["member1", false],
      ["lead1", true],
      ["lead2", true],
    ]);
    expect(await countRsvps("c1", "2026-02-05")).toBe(3);
  });

  it("getRsvp returns a Facilitator as attending even with no stored RSVP", async () => {
    mockQueries(["lead1"], []);
    ddbMock.on(GetCommand).resolves({});

    expect(await getRsvp("c1", "2026-02-05", "lead1")).toMatchObject({
      userId: "lead1",
      facilitator: true,
    });
    expect(await getRsvp("c1", "2026-02-05", "member1")).toBeUndefined();
  });

  it("looks the chapter's Facilitators up once across repeated calls", async () => {
    mockQueries(["lead1"], []);
    ddbMock.on(GetCommand).resolves({});

    await getRsvp("c1", "2026-02-05", "a");
    await getRsvp("c1", "2026-02-12", "b");
    await countRsvps("c1", "2026-02-19");

    const leaderQueries = ddbMock
      .commandCalls(QueryCommand)
      .filter((c) => c.args[0].input.ExpressionAttributeValues?.[":prefix"] === "MEMBER#");
    expect(leaderQueries).toHaveLength(1);
  });
});

describe("cancelMeeting", () => {
  it("throws when no meeting exists for that date and it isn't a recurring occurrence", async () => {
    ddbMock.on(GetCommand).resolves({});
    await expect(cancelMeeting("c1", "2026-02-05")).rejects.toThrow(/no meeting/i);
  });

  it("materializes a still-virtual recurring occurrence, then cancels it", async () => {
    // 2026-02-05 is a Thursday.
    ddbMock
      .on(GetCommand)
      .resolvesOnce({}) // getMeeting inside ensureMeeting -> none yet
      .resolvesOnce({
        Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "123 Main St" },
      }); // getRecurrence
    ddbMock.on(PutCommand).resolves({});
    ddbMock
      .on(UpdateCommand)
      .resolves({ Attributes: { chapterId: "c1", date: "2026-02-05", status: "canceled" } });

    const result = await cancelMeeting("c1", "2026-02-05");

    expect(result.status).toBe("canceled");
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(1);
  });

  it("throws when the meeting is already canceled", async () => {
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", date: "2026-02-05", status: "canceled" } });
    await expect(cancelMeeting("c1", "2026-02-05")).rejects.toThrow(/already canceled/i);
  });

  it("flips status to canceled for an existing scheduled meeting", async () => {
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", date: "2026-02-05", status: "scheduled" } });
    ddbMock
      .on(UpdateCommand)
      .resolves({ Attributes: { chapterId: "c1", date: "2026-02-05", status: "canceled" } });

    const result = await cancelMeeting("c1", "2026-02-05");

    expect(result.status).toBe("canceled");
    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.ExpressionAttributeValues).toEqual({ ":canceled": "canceled" });
    expect(call?.ConditionExpression).toBe("attribute_exists(PK)");
  });
});

describe("moveMeeting", () => {
  const now = new Date("2026-02-01T12:00:00Z");
  const stored = {
    chapterId: "c1",
    date: "2026-02-05",
    time: "19:00",
    address: "123 Main St",
    source: "recurring",
    topic: "Free Will",
    instructions: null,
    status: "scheduled",
  };

  it("creates the meeting on the new date, carries RSVPs over, and marks the old date moved", async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({ Item: stored }) // ensureMeeting(old)
      .resolvesOnce({}) // nothing stored on the new date
      .resolvesOnce({ Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "x" } }); // recurrence (Thursdays)
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(UpdateCommand).resolves({});
    ddbMock.on(QueryCommand).resolves({
      Items: [{ chapterId: "c1", date: "2026-02-05", userId: "m1", rsvpAt: "t" }],
    });

    // 2026-02-07 is a Saturday - not a recurring date.
    const moved = await moveMeeting("c1", "2026-02-05", "2026-02-07", { time: "18:00" }, now);

    expect(moved).toMatchObject({
      date: "2026-02-07",
      time: "18:00",
      address: "123 Main St",
      topic: "Free Will",
      source: "manual",
    });
    const puts = ddbMock.commandCalls(PutCommand).map((c) => c.args[0].input.Item);
    expect(puts.map((i) => i?.SK)).toEqual(["MEETING#2026-02-07", "MEETING#2026-02-07#RSVP#m1"]);
    const update = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(update?.Key).toEqual({ PK: "CHAPTER#c1", SK: "MEETING#2026-02-05" });
    expect(update?.ExpressionAttributeValues).toEqual({
      ":canceled": "canceled",
      ":to": "2026-02-07",
    });
  });

  it("refuses a date the recurring schedule already has a meeting on", async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({ Item: stored })
      .resolvesOnce({})
      .resolvesOnce({ Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "x" } });

    // 2026-02-12 is the next Thursday.
    await expect(moveMeeting("c1", "2026-02-05", "2026-02-12", {}, now)).rejects.toThrow(
      /already a meeting/,
    );
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("refuses a date in the past", async () => {
    await expect(moveMeeting("c1", "2026-02-05", "2026-01-20", {}, now)).rejects.toThrow(
      /hasn't passed/,
    );
  });
});

describe("updateMeetingDetails", () => {
  it("materializes a still-virtual occurrence before applying edits", async () => {
    ddbMock
      .on(GetCommand)
      .resolvesOnce({}) // getMeeting inside ensureMeeting -> none yet
      .resolvesOnce({ Item: { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "old" } }); // getRecurrence
    ddbMock.on(PutCommand).resolves({}); // ensureMeeting's materialization
    ddbMock.on(UpdateCommand).resolves({
      Attributes: {
        chapterId: "c1",
        date: "2026-02-05",
        time: "20:00",
        address: "old",
        status: "scheduled",
      },
    });

    const result = await updateMeetingDetails("c1", "2026-02-05", { time: "20:00" });

    expect(result.time).toBe("20:00");
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
  });

  it("refuses to edit a canceled meeting", async () => {
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", date: "2026-02-05", status: "canceled" } });

    await expect(updateMeetingDetails("c1", "2026-02-05", { time: "20:00" })).rejects.toThrow(
      /canceled/i,
    );
  });

  it("only sets the fields actually given", async () => {
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { chapterId: "c1", date: "2026-02-05", status: "scheduled" } });
    ddbMock.on(UpdateCommand).resolves({ Attributes: { chapterId: "c1", date: "2026-02-05" } });

    await updateMeetingDetails("c1", "2026-02-05", { address: "456 New St" });

    const call = ddbMock.commandCalls(UpdateCommand)[0]?.args[0].input;
    expect(call?.UpdateExpression).toBe("SET #address = :address");
    expect(call?.ExpressionAttributeValues).toEqual({ ":address": "456 New St" });
  });
});

describe("listMeetingSiblingsInRange", () => {
  it("queries one sort-key range and sorts each sibling kind into its list", async () => {
    ddbMock
      .on(QueryCommand)
      .resolvesOnce({
        Items: [
          {
            PK: "CHAPTER#c1",
            SK: "MEETING#2026-02-05#RSVP#u1",
            chapterId: "c1",
            date: "2026-02-05",
            userId: "u1",
            rsvpAt: "a",
          },
          {
            PK: "CHAPTER#c1",
            SK: "MEETING#2026-02-05#DECLINE#u2",
            chapterId: "c1",
            date: "2026-02-05",
            userId: "u2",
            declinedAt: "b",
          },
          {
            PK: "CHAPTER#c1",
            SK: "MEETING#2026-02-12#WAITLIST#u3",
            chapterId: "c1",
            date: "2026-02-12",
            userId: "u3",
            joinedAt: "c",
          },
          {
            PK: "CHAPTER#c1",
            SK: "MEETING#2026-02-12#CHECKIN#u3",
            chapterId: "c1",
            date: "2026-02-12",
            userId: "u3",
            status: "here",
          },
        ],
        LastEvaluatedKey: { PK: "CHAPTER#c1", SK: "x" },
      })
      .resolvesOnce({
        Items: [
          {
            PK: "CHAPTER#c1",
            SK: "MEETING#2026-02-12#REVIEW#u1",
            chapterId: "c1",
            date: "2026-02-12",
            userId: "u1",
            rating: 5,
          },
          {
            PK: "CHAPTER#c1",
            SK: "MEETING#2026-02-12#REVIEW_DISMISSED#u4",
            chapterId: "c1",
            date: "2026-02-12",
            userId: "u4",
          },
        ],
      });

    const out = await listMeetingSiblingsInRange("c1", "2026-02-05", "2026-02-12");

    const calls = ddbMock.commandCalls(QueryCommand);
    expect(calls).toHaveLength(2);
    expect(calls[0].args[0].input.ExpressionAttributeValues).toEqual({
      ":pk": "CHAPTER#c1",
      ":from": "MEETING#2026-02-05#",
      ":to": "MEETING#2026-02-12#~",
    });
    expect(out.rsvps).toEqual([{ chapterId: "c1", date: "2026-02-05", userId: "u1", rsvpAt: "a" }]);
    expect(out.declines.map((d) => d.userId)).toEqual(["u2"]);
    expect(out.waitlist.map((w) => w.userId)).toEqual(["u3"]);
    expect(out.reviews.map((r) => r.userId)).toEqual(["u1"]);
    expect(out.dismissedReviews).toEqual([{ date: "2026-02-12", userId: "u4" }]);
  });
});
