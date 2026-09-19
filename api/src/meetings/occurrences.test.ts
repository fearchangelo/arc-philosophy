import { describe, expect, it } from "vitest";
import { nextWeekdayDates } from "./occurrences.js";

describe("nextWeekdayDates", () => {
  it("includes the start date when it already falls on the target weekday", () => {
    // 2026-01-01 is a Thursday (day 4).
    const dates = nextWeekdayDates(4, 3, new Date("2026-01-01T12:00:00Z"));
    expect(dates).toEqual(["2026-01-01", "2026-01-08", "2026-01-15"]);
  });

  it("finds the next occurrence when the start date is not the target weekday", () => {
    // 2026-01-01 is Thursday; asking for Sunday (0) should land on 2026-01-04.
    const dates = nextWeekdayDates(0, 2, new Date("2026-01-01T12:00:00Z"));
    expect(dates).toEqual(["2026-01-04", "2026-01-11"]);
  });

  it("wraps correctly across a month boundary", () => {
    const dates = nextWeekdayDates(4, 1, new Date("2026-01-29T00:00:00Z"));
    expect(dates).toEqual(["2026-01-29"]);
  });

  it("returns an empty array when count is 0", () => {
    expect(nextWeekdayDates(2, 0, new Date("2026-01-01T00:00:00Z"))).toEqual([]);
  });

  it("rejects an out-of-range weekday", () => {
    expect(() => nextWeekdayDates(7, 1)).toThrow(/0-6/);
  });
});
