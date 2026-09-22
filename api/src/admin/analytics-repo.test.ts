import { beforeEach, describe, expect, it, vi } from "vitest";
import * as meetingsRepo from "../meetings/repo.js";
import { getAnalyticsSummary } from "./analytics-repo.js";

describe("getAnalyticsSummary", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("aggregates meetings across chapters and weeks", async () => {
    vi.spyOn(meetingsRepo, "listMeetingsInRange").mockResolvedValue([
      {
        chapterId: "c1",
        date: "2026-02-05", // Thursday, ISO week 6
        time: "19:00",
        address: "a",
        source: "recurring",
        attendanceCount: 10,
        photoUrl: null,
        topic: null,
        instructions: null,
        status: "scheduled",
        createdAt: "",
      },
      {
        chapterId: "c2",
        date: "2026-02-06", // Friday, same ISO week 6
        time: "19:00",
        address: "b",
        source: "manual",
        attendanceCount: null, // not yet reported
        photoUrl: null,
        topic: null,
        instructions: null,
        status: "scheduled",
        createdAt: "",
      },
      {
        chapterId: "c1",
        date: "2026-02-12", // next week (7)
        time: "19:00",
        address: "a",
        source: "recurring",
        attendanceCount: 8,
        photoUrl: null,
        topic: null,
        instructions: null,
        status: "scheduled",
        createdAt: "",
      },
    ]);

    const summary = await getAnalyticsSummary(8, new Date("2026-02-15T00:00:00Z"));

    expect(summary.totalMeetings).toBe(3);
    expect(summary.chaptersActive).toBe(2);
    expect(summary.meetingsWithAttendanceReported).toBe(2);
    expect(summary.totalAttendance).toBe(18);
    expect(summary.averageAttendance).toBe(9);
    expect(summary.byWeek).toEqual([
      { weekId: "2026-W06", meetings: 2, attendance: 10 },
      { weekId: "2026-W07", meetings: 1, attendance: 8 },
    ]);
  });

  it("returns a null average when nothing has been reported yet", async () => {
    vi.spyOn(meetingsRepo, "listMeetingsInRange").mockResolvedValue([]);

    const summary = await getAnalyticsSummary();

    expect(summary.totalMeetings).toBe(0);
    expect(summary.averageAttendance).toBeNull();
    expect(summary.byWeek).toEqual([]);
  });
});
