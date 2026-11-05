import { describe, expect, it } from "vitest";
import { buildCsv, leadText, recordPill } from "./rsvpHistory";
import type { HistorySummary, RsvpExport } from "./types";

const summary = (over: Partial<HistorySummary>): HistorySummary => ({
  total: 0,
  kept: 0,
  came: 0,
  lateCancels: 0,
  noShows: 0,
  excused: 0,
  cancelled: 0,
  ...over,
});

describe("recordPill", () => {
  it("shows the worst thing first", () => {
    expect(recordPill(summary({ total: 5, kept: 3, noShows: 1, lateCancels: 1 })).tone).toBe("bad");
    expect(recordPill(summary({ total: 5, kept: 3, lateCancels: 2 })).tone).toBe("warn");
    expect(recordPill(summary({})).tone).toBe("new");
    expect(recordPill(summary({ total: 4, kept: 4 }))).toEqual({
      tone: "good",
      text: "Kept 4 of 4",
    });
  });
});

describe("leadText", () => {
  it("switches from hours to days at two days", () => {
    expect(leadText(null)).toBe("");
    expect(leadText(16.4)).toBe("16h before");
    expect(leadText(72)).toBe("3 days before");
  });
});

describe("buildCsv", () => {
  const data: RsvpExport = {
    timeZone: "America/Vancouver",
    events: [
      {
        userName: 'Ann "The Reliable" O\'Neil, Esq.',
        date: "2026-10-09",
        action: "cancelled",
        at: "2026-10-10T04:14:00Z",
        hoursBefore: 17,
        late: true,
        userId: "u1",
        chapterId: "c1",
      },
    ],
    rows: [
      {
        userName: "Bob",
        date: "2026-10-09",
        time: "19:00",
        firstRsvpAt: "2026-10-01T15:00:00Z",
        cancelledAt: null,
        hoursBefore: null,
        outcome: "came",
      },
    ],
  };

  it("quotes cells with commas or quotes and stamps times in the group's zone", () => {
    const csv = buildCsv(data, "events");
    expect(csv.split("\n")[0]).toBe("member,meeting,action,at,hours_before,late");
    expect(csv.split("\n")[1]).toBe(
      '"Ann ""The Reliable"" O\'Neil, Esq.",2026-10-09,cancelled,2026-10-09 21:14,17,true',
    );
  });

  it("writes one row per member per meeting in the meetings format", () => {
    const csv = buildCsv(data, "meetings");
    expect(csv.split("\n")[1]).toBe("Bob,2026-10-09,19:00,2026-10-01 08:00,,,came");
  });
});
