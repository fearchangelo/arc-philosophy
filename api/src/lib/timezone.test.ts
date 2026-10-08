import { describe, expect, it } from "vitest";
import { hasMeetingStarted, localDateIn, zonedTimeToUtc } from "./timezone.js";

describe("zonedTimeToUtc", () => {
  it("converts a wall-clock time to UTC using the zone's current offset", () => {
    expect(zonedTimeToUtc("2026-07-01", "19:00", "America/New_York").toISOString()).toBe(
      "2026-07-01T23:00:00.000Z", // EDT, UTC-4
    );
  });

  it("picks up a different offset across a DST transition, same zone", () => {
    expect(zonedTimeToUtc("2026-01-01", "19:00", "America/New_York").toISOString()).toBe(
      "2026-01-02T00:00:00.000Z", // EST, UTC-5
    );
  });

  it("handles a zone ahead of UTC", () => {
    expect(zonedTimeToUtc("2026-01-15", "19:00", "Pacific/Auckland").toISOString()).toBe(
      "2026-01-15T06:00:00.000Z", // NZDT, UTC+13
    );
  });

  it("handles a half-hour offset", () => {
    expect(zonedTimeToUtc("2026-10-07", "19:00", "Asia/Kolkata").toISOString()).toBe(
      "2026-10-07T13:30:00.000Z", // IST, UTC+5:30
    );
  });

  it("handles the US spring-forward transition correctly on both sides", () => {
    expect(zonedTimeToUtc("2026-03-08", "01:30", "America/New_York").toISOString()).toBe(
      "2026-03-08T06:30:00.000Z", // still EST before 2am local
    );
    expect(zonedTimeToUtc("2026-03-08", "10:00", "America/New_York").toISOString()).toBe(
      "2026-03-08T14:00:00.000Z", // EDT after the jump
    );
  });
});

describe("hasMeetingStarted", () => {
  it("is true once the real start instant is in the past, even same calendar date in UTC", () => {
    // 19:00 in Auckland (UTC+13) on 2026-10-08 is 2026-10-08T06:00:00Z -
    // if "now" is an hour after that, it's started, even though "now"'s
    // own UTC calendar date agrees with the meeting's stored date.
    const now = new Date("2026-10-08T07:00:00.000Z");
    expect(hasMeetingStarted("2026-10-08", "19:00", "Pacific/Auckland", now)).toBe(true);
  });

  it("is false when the meeting's real start is still ahead, even past midnight UTC on that date", () => {
    // 19:00 in Honolulu (UTC-10) on 2026-10-07 is 2026-10-08T05:00:00Z -
    // "now" being past UTC midnight into the 8th doesn't mean it's started.
    const now = new Date("2026-10-08T02:00:00.000Z");
    expect(hasMeetingStarted("2026-10-07", "19:00", "Pacific/Honolulu", now)).toBe(false);
  });

  it("is true exactly at the start instant (inclusive)", () => {
    const now = zonedTimeToUtc("2026-10-07", "19:00", "America/New_York");
    expect(hasMeetingStarted("2026-10-07", "19:00", "America/New_York", now)).toBe(true);
  });
});

describe("localDateIn", () => {
  it("can be a day ahead of UTC for a zone ahead of it", () => {
    const now = new Date("2026-10-07T12:00:00.000Z");
    expect(now.toISOString().slice(0, 10)).toBe("2026-10-07");
    expect(localDateIn("Pacific/Auckland", now)).toBe("2026-10-08");
  });

  it("can still be behind the UTC date for a zone behind it", () => {
    const now = new Date("2026-10-08T05:00:00.000Z");
    expect(now.toISOString().slice(0, 10)).toBe("2026-10-08");
    expect(localDateIn("Pacific/Honolulu", now)).toBe("2026-10-07");
  });
});
