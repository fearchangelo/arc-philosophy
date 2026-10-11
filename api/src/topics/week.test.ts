import { describe, expect, it } from "vitest";
import { isoWeekId, topicWeekId } from "./week.js";

describe("isoWeekId", () => {
  it("computes a known mid-year week", () => {
    // 2026-02-19 is a Thursday in ISO week 8.
    expect(isoWeekId(new Date("2026-02-19T12:00:00Z"))).toBe("2026-W08");
  });

  it("agrees across every day of the same ISO week", () => {
    const monday = isoWeekId(new Date("2026-02-16T00:00:00Z"));
    const sunday = isoWeekId(new Date("2026-02-22T23:59:59Z"));
    expect(monday).toBe("2026-W08");
    expect(sunday).toBe("2026-W08");
  });

  it("assigns the last days of December to week 53/next year's week 1 correctly", () => {
    // 2025-12-31 is a Wednesday, in the same ISO week as 2026-01-01
    // (Thursday) - both belong to ISO week 1 of 2026, not week 53 of 2025.
    expect(isoWeekId(new Date("2025-12-31T00:00:00Z"))).toBe("2026-W01");
    expect(isoWeekId(new Date("2026-01-01T00:00:00Z"))).toBe("2026-W01");
  });

  it("assigns early January days that belong to the previous ISO year", () => {
    // 2027-01-01 is a Friday - its ISO week's Thursday falls in 2026, so
    // it belongs to 2026's last week, not 2027-W01.
    expect(isoWeekId(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53");
  });
});

describe("topicWeekId", () => {
  it("keys a Sunday publish to the week ahead, Sunday through Saturday", () => {
    // 2026-10-11 is a Sunday; 2026-10-12..17 (Mon-Sat) are ISO week 42.
    const sunday = topicWeekId(new Date("2026-10-11T16:15:00Z"));
    expect(sunday).toBe("2026-W42");
    expect(topicWeekId(new Date("2026-10-12T00:00:00Z"))).toBe(sunday);
    expect(topicWeekId(new Date("2026-10-17T23:59:59Z"))).toBe(sunday);
  });

  it("moves to the next topic week on the following Sunday", () => {
    expect(topicWeekId(new Date("2026-10-18T00:00:00Z"))).toBe("2026-W43");
  });
});
