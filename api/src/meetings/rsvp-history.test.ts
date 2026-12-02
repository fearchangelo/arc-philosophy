import { describe, expect, it } from "vitest";
import {
  buildHistories,
  cancelPattern,
  firstRsvpAt,
  outcomeFor,
  summarize,
} from "./rsvp-history.js";
import { effectiveRsvpSettings, parseRsvpSettings, rsvpsClosed } from "./rsvp-settings.js";
import type { CheckIn, RsvpLogEntry } from "../types.js";

function log(partial: Partial<RsvpLogEntry>): RsvpLogEntry {
  return {
    chapterId: "c1",
    date: "2026-10-10",
    userId: "u1",
    action: "going",
    at: "2026-09-21T09:00:00Z",
    hoursBefore: 400,
    ...partial,
  };
}

const past = { date: "2026-10-10", started: true };

describe("outcomeFor", () => {
  it("prefers a check-in over anything in the log", () => {
    const checkIn = { status: "here" } as CheckIn;
    expect(outcomeFor(past, [log({ action: "cancelled", late: true })], checkIn, false)).toBe(
      "came",
    );
    expect(outcomeFor(past, [], { status: "no_show" } as CheckIn, true)).toBe("no_show");
  });

  it("tells a late cancel from an early one by the logged flag", () => {
    expect(
      outcomeFor(past, [log({}), log({ action: "cancelled", late: true })], undefined, false),
    ).toBe("late_cancel");
    expect(outcomeFor(past, [log({}), log({ action: "cancelled" })], undefined, false)).toBe(
      "cancelled",
    );
  });

  it("counts a re-RSVP after cancelling as going again", () => {
    const logs = [log({}), log({ action: "cancelled", late: true }), log({ action: "going" })];
    expect(outcomeFor(past, logs, undefined, true)).toBe("rsvped");
    expect(outcomeFor({ ...past, started: false }, logs, undefined, true)).toBe("going");
  });

  it("covers RSVPs made before logging existed, and the waitlist", () => {
    expect(outcomeFor(past, [], undefined, true)).toBe("rsvped");
    expect(outcomeFor(past, [log({ action: "waitlisted" })], undefined, false)).toBe("waitlist");
    expect(outcomeFor(past, [], undefined, false)).toBe("none");
  });

  it("leaves no mark when a Facilitator took them off", () => {
    expect(outcomeFor(past, [log({}), log({ action: "removed" })], undefined, false)).toBe("none");
    // ...even after an earlier late cancel of their own, since they'd RSVP'd again.
    const logs = [
      log({}),
      log({ action: "cancelled", late: true }),
      log({ action: "going" }),
      log({ action: "removed" }),
    ];
    expect(outcomeFor(past, logs, undefined, false)).toBe("none");
    expect(
      outcomeFor(past, [log({}), log({ action: "moved_to_waitlist" })], undefined, false),
    ).toBe("waitlist");
  });
});

describe("summarize", () => {
  it("counts what happened, leaving out upcoming and waitlist-only meetings", () => {
    expect(
      summarize(["came", "rsvped", "late_cancel", "no_show", "going", "waitlist", "none"]),
    ).toEqual({
      total: 4,
      kept: 2,
      came: 1,
      lateCancels: 1,
      noShows: 1,
      excused: 0,
      cancelled: 0,
    });
  });
});

describe("cancelPattern", () => {
  it("finds the usual weekday/time and lead of late cancels, in the group's timezone", () => {
    const logs = [
      // Fridays ~9pm London (BST, UTC+1).
      log({ action: "cancelled", late: true, at: "2026-10-09T20:14:00Z", hoursBefore: 16 }),
      log({ action: "cancelled", late: true, at: "2026-10-02T19:02:00Z", hoursBefore: 18 }),
      log({ action: "cancelled", late: false, at: "2026-09-01T10:00:00Z", hoursBefore: 100 }),
    ];
    expect(cancelPattern(logs, "Europe/London")).toEqual({
      weekday: 5,
      partOfDay: "evening",
      avgHoursBefore: 17,
    });
  });

  it("needs at least two late cancels", () => {
    expect(cancelPattern([log({ action: "cancelled", late: true })], "UTC")).toBeNull();
  });
});

describe("buildHistories", () => {
  it("gives everyone in the window one outcome per meeting, oldest first", () => {
    const meetings = [
      { date: "2026-10-03", started: true },
      { date: "2026-10-10", started: true },
    ];
    const histories = buildHistories({
      meetings,
      logs: [
        log({ date: "2026-10-03" }),
        log({ date: "2026-10-03", action: "cancelled", late: true }),
        log({ date: "2026-09-01", userId: "outside-window" }),
      ],
      checkIns: [{ date: "2026-10-10", userId: "u1", status: "here" } as CheckIn],
      going: new Map([["2026-10-10", new Set(["u2"])]]),
      timeZone: "UTC",
    });
    expect(histories.get("u1")?.outcomes).toEqual(["late_cancel", "came"]);
    expect(histories.get("u2")?.outcomes).toEqual(["none", "rsvped"]);
    expect(histories.has("outside-window")).toBe(false);
  });
});

describe("firstRsvpAt", () => {
  it("is the first Going or waitlist join for that meeting", () => {
    const logs = [log({ at: "a", action: "waitlisted" }), log({ at: "b" })];
    expect(firstRsvpAt(logs, "u1", "2026-10-10")).toBe("a");
    expect(firstRsvpAt(logs, "u1", "2026-10-17")).toBeNull();
  });
});

describe("RSVP settings", () => {
  it("keeps a waitlist and auto-promotion only when they mean something", () => {
    expect(parseRsvpSettings({ capacity: "", waitlist: true, autoPromote: true })).toMatchObject({
      capacity: null,
      waitlist: false,
      autoPromote: false,
    });
    expect(parseRsvpSettings({ capacity: 30, waitlist: true, autoPromote: true })).toMatchObject({
      capacity: 30,
      waitlist: true,
      autoPromote: true,
      lateCancelHours: 24,
    });
    expect(() => parseRsvpSettings({ capacity: 0 })).toThrow();
  });

  it("uses the meeting's own settings, else its series', else everything off", () => {
    const rule = { rsvpSettings: parseRsvpSettings({ capacity: 20 }) };
    const own = parseRsvpSettings({ capacity: 5 });
    expect(effectiveRsvpSettings({ source: "recurring", rsvpSettings: own }, rule).capacity).toBe(
      5,
    );
    expect(effectiveRsvpSettings({ source: "recurring" }, rule).capacity).toBe(20);
    expect(effectiveRsvpSettings({ source: "manual" }, rule).capacity).toBeNull();
  });

  it("closes RSVPs the configured number of hours before the start", () => {
    const settings = parseRsvpSettings({ closeHoursBefore: 4 });
    const start = "2026-10-17";
    expect(rsvpsClosed(settings, start, "14:00", "UTC", new Date("2026-10-17T09:30:00Z"))).toBe(
      false,
    );
    expect(rsvpsClosed(settings, start, "14:00", "UTC", new Date("2026-10-17T10:30:00Z"))).toBe(
      true,
    );
  });
});
