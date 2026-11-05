import { describe, expect, it } from "vitest";
import { isoWeekId } from "./week";

describe("isoWeekId", () => {
  it.each([
    ["2026-01-01T12:00:00Z", "2026-W01"], // Thursday
    ["2024-12-30T12:00:00Z", "2025-W01"], // Monday of ISO week 1 of 2025
    ["2027-01-03T12:00:00Z", "2026-W53"], // Sunday ending a 53-week year
    ["2026-11-04T12:00:00Z", "2026-W45"],
  ])("%s is %s", (date, weekId) => {
    expect(isoWeekId(new Date(date))).toBe(weekId);
  });
});
