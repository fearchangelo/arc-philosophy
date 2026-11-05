import { describe, expect, it } from "vitest";
import type { MeetingSiblings } from "./repo.js";
import {
  dateRange,
  declinedFor,
  goingMembersFor,
  reviewDismissedFor,
  reviewFor,
  reviewsFor,
  rsvpFor,
  rsvpsFor,
  waitlistFor,
} from "./siblings.js";

const siblings: MeetingSiblings = {
  rsvps: [
    { chapterId: "c1", date: "2026-02-05", userId: "u1", rsvpAt: "2026-02-01T00:00:00Z" },
    { chapterId: "c1", date: "2026-02-05", userId: "lead1", rsvpAt: "2026-02-02T00:00:00Z" },
    { chapterId: "c1", date: "2026-02-12", userId: "u2", rsvpAt: "2026-02-03T00:00:00Z" },
  ],
  declines: [{ chapterId: "c1", date: "2026-02-12", userId: "u1", declinedAt: "x" }],
  waitlist: [
    { chapterId: "c1", date: "2026-02-05", userId: "w2", joinedAt: "2026-02-02T00:00:00Z" },
    { chapterId: "c1", date: "2026-02-05", userId: "w1", joinedAt: "2026-02-01T00:00:00Z" },
  ],
  reviews: [{ chapterId: "c1", date: "2026-02-05", userId: "u1", rating: 4 } as never],
  dismissedReviews: [{ date: "2026-02-05", userId: "u2" }],
};
const leaders = ["lead1", "lead2"];

describe("siblings lookups mirror the per-item readers", () => {
  it("rsvpsFor: stored RSVPs plus every Facilitator, each once", () => {
    const rows = rsvpsFor(siblings, leaders, "c1", "2026-02-05");
    expect(rows.map((r) => [r.userId, Boolean(r.facilitator)])).toEqual([
      ["u1", false],
      ["lead1", true],
      ["lead2", true],
    ]);
    expect(rsvpsFor(siblings, [], "c1", "2026-02-19")).toEqual([]);
  });

  it("rsvpFor: a member's stored RSVP, a Facilitator's implicit one, nothing for anonymous", () => {
    expect(rsvpFor(siblings, leaders, "c1", "2026-02-05", "u1")?.rsvpAt).toBe(
      "2026-02-01T00:00:00Z",
    );
    expect(rsvpFor(siblings, leaders, "c1", "2026-02-12", "lead2")).toMatchObject({
      facilitator: true,
      rsvpAt: "",
    });
    expect(rsvpFor(siblings, leaders, "c1", "2026-02-12", "u1")).toBeUndefined();
    expect(rsvpFor(siblings, leaders, "c1", "2026-02-05", "")).toBeUndefined();
  });

  it("goingMembersFor leaves Facilitators out; waitlistFor is first in line first", () => {
    expect(goingMembersFor(siblings, leaders, "2026-02-05").map((r) => r.userId)).toEqual(["u1"]);
    expect(waitlistFor(siblings, "2026-02-05").map((w) => w.userId)).toEqual(["w1", "w2"]);
  });

  it("declines, reviews and dismissals are matched by date and member", () => {
    expect(declinedFor(siblings, "2026-02-12", "u1")).toBe(true);
    expect(declinedFor(siblings, "2026-02-05", "u1")).toBe(false);
    expect(reviewsFor(siblings, "2026-02-05")).toHaveLength(1);
    expect(reviewFor(siblings, "2026-02-05", "u1")).toBeDefined();
    expect(reviewFor(siblings, "2026-02-05", "u2")).toBeUndefined();
    expect(reviewDismissedFor(siblings, "2026-02-05", "u2")).toBe(true);
  });

  it("dateRange finds the earliest and latest date", () => {
    expect(dateRange(["2026-02-12", "2026-02-05", "2026-02-13"])).toEqual({
      from: "2026-02-05",
      to: "2026-02-13",
    });
  });
});
