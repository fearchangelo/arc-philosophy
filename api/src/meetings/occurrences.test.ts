import { describe, expect, it } from "vitest";
import { matchesRecurrence, nextRecurringDates } from "./occurrences.js";
import type { RecurrenceRule } from "../types.js";

function rule(overrides: Partial<RecurrenceRule> = {}): RecurrenceRule {
  return { chapterId: "c1", dayOfWeek: 4, time: "19:00", address: "123 Main St", ...overrides };
}

describe("nextRecurringDates - weekly (intervalWeeks omitted/1)", () => {
  it("includes the start date when it already falls on the target weekday", () => {
    // 2026-01-01 is a Thursday (day 4).
    const dates = nextRecurringDates(rule(), 3, new Date("2026-01-01T12:00:00Z"));
    expect(dates).toEqual(["2026-01-01", "2026-01-08", "2026-01-15"]);
  });

  it("finds the next occurrence when the start date is not the target weekday", () => {
    // 2026-01-01 is Thursday; asking for Sunday (0) should land on 2026-01-04.
    const dates = nextRecurringDates(rule({ dayOfWeek: 0 }), 2, new Date("2026-01-01T12:00:00Z"));
    expect(dates).toEqual(["2026-01-04", "2026-01-11"]);
  });

  it("wraps correctly across a month boundary", () => {
    const dates = nextRecurringDates(rule(), 1, new Date("2026-01-29T00:00:00Z"));
    expect(dates).toEqual(["2026-01-29"]);
  });

  it("returns an empty array when count is 0", () => {
    expect(nextRecurringDates(rule({ dayOfWeek: 2 }), 0, new Date("2026-01-01T00:00:00Z"))).toEqual([]);
  });

  it("rejects an out-of-range weekday", () => {
    expect(() => nextRecurringDates(rule({ dayOfWeek: 7 }), 1)).toThrow(/0-6/);
  });
});

describe("nextRecurringDates - every 2 weeks", () => {
  it("only returns dates aligned with startDate", () => {
    // 2026-01-01 (Thu) is the anchor; the next Thursday (01-08) is off-cycle.
    const dates = nextRecurringDates(
      rule({ intervalWeeks: 2, startDate: "2026-01-01" }),
      3,
      new Date("2026-01-01T00:00:00Z"),
    );
    expect(dates).toEqual(["2026-01-01", "2026-01-15", "2026-01-29"]);
  });

  it("skips forward correctly when querying from mid-cycle", () => {
    const dates = nextRecurringDates(
      rule({ intervalWeeks: 2, startDate: "2026-01-01" }),
      2,
      new Date("2026-01-09T00:00:00Z"),
    );
    expect(dates).toEqual(["2026-01-15", "2026-01-29"]);
  });
});

describe("nextRecurringDates - every month (4 weeks)", () => {
  it("only returns dates 4 weeks apart from startDate", () => {
    const dates = nextRecurringDates(
      rule({ intervalWeeks: 4, startDate: "2026-01-01" }),
      3,
      new Date("2026-01-01T00:00:00Z"),
    );
    expect(dates).toEqual(["2026-01-01", "2026-01-29", "2026-02-26"]);
  });
});

describe("matchesRecurrence", () => {
  it("matches any date on the right weekday when intervalWeeks/startDate are absent (legacy rules)", () => {
    expect(matchesRecurrence(rule(), "2026-01-08")).toBe(true);
    expect(matchesRecurrence(rule(), "2026-01-09")).toBe(false);
  });

  it("rejects an off-cycle date for a biweekly rule", () => {
    const r = rule({ intervalWeeks: 2, startDate: "2026-01-01" });
    expect(matchesRecurrence(r, "2026-01-01")).toBe(true);
    expect(matchesRecurrence(r, "2026-01-08")).toBe(false);
    expect(matchesRecurrence(r, "2026-01-15")).toBe(true);
  });

  it("rejects a date before startDate", () => {
    const r = rule({ intervalWeeks: 2, startDate: "2026-01-15" });
    expect(matchesRecurrence(r, "2026-01-01")).toBe(false);
  });
});
