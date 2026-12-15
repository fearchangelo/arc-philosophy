import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../chapters/repo.js");
vi.mock("../../chapters/membership-repo.js");
vi.mock("../../chat/repo.js");
vi.mock("../../meetings/repo.js");
vi.mock("../../meetings/nearby.js");
vi.mock("../../meetings/reviews-repo.js");
vi.mock("../../meetings/rsvp-tracking.js");
vi.mock("../../locations/repo.js");
vi.mock("../../privacy/personal-data.js");
vi.mock("../../profile/repo.js");
vi.mock("../../admin/audit-repo.js");
vi.mock("../../admin/users-repo.js");
vi.mock("../../topics/repo.js");
vi.mock("../../topic-catalog/repo.js");
vi.mock("../../geocode/geocode.js");
vi.mock("../../flags/repo.js");
vi.mock("../../topic-suggestions/repo.js");
vi.mock("../../reports/repo.js");
vi.mock("../../notifications/repo.js");
vi.mock("../../push/devices-repo.js");
vi.mock("../../auth/rate-limit.js");

import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as meetings from "../../meetings/repo.js";
import * as nearbyMeetings from "../../meetings/nearby.js";
import * as reviews from "../../meetings/reviews-repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as topics from "../../topics/repo.js";
import * as topicCatalog from "../../topic-catalog/repo.js";
import * as flags from "../../flags/repo.js";
import * as notifications from "../../notifications/repo.js";
import { handler } from "../handler.js";
import {
  makeEvent,
  DEFAULT_RSVP_STATE,
  asAdmin,
  asMember,
  ALL_FLAGS_OFF,
  resetRouteMocks,
  membershipFixture,
  chapterFixture,
  noSiblings,
} from "./test-setup.js";

beforeEach(resetRouteMocks);

describe("POST /chapters/{chapterId}/meetings/{date}/rsvp", () => {
  const route = "POST /chapters/{chapterId}/meetings/{date}/rsvp";
  const pathParameters = { chapterId: "c1", date: "2026-02-05" };

  it("rejects a non-member with 403 and never calls rsvp", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(403);
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("maps a repo validation error to 400, not 500", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.rsvp).mockRejectedValue(
      new Error("No meeting scheduled for chapter c1 on 2026-02-05"),
    );

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(400);
  });

  it("lets an Admin RSVP without a membership check", async () => {
    const res = await handler(makeEvent({ routeKey: route, claims: asAdmin, pathParameters }));

    expect(res.statusCode).toBe(204);
    expect(membership.getMembership).not.toHaveBeenCalled();
    expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-02-05", "admin1");
  });

  it("rejects joining a meeting that's already started with 400, even for an Admin - it can still be viewed, just not joined", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      materialized: true,
    } as never);
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));

    try {
      const res = await handler(makeEvent({ routeKey: route, claims: asAdmin, pathParameters }));

      expect(res.statusCode).toBe(400);
      expect(meetings.rsvp).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("still allows RSVPing to a meeting that hasn't started yet", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      materialized: true,
    } as never);
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));

    try {
      const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

      expect(res.statusCode).toBe(204);
      expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-02-05", "member1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears that meeting's RSVP reminder from the member's notifications", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(204);
    expect(notifications.deleteNotification).toHaveBeenCalledWith(
      "member1",
      "meeting-reminder-c1-2026-02-05",
    );
  });
});

describe("GET /chapters/{chapterId}/recurrence", () => {
  it("returns the rule with no membership check", async () => {
    vi.mocked(meetings.getRecurrence).mockResolvedValue({
      chapterId: "c1",
      dayOfWeek: 4,
      time: "19:00",
      address: "123 Main St",
      intervalWeeks: 2,
      startDate: "2026-01-01",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/recurrence",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.getMembership).not.toHaveBeenCalled();
    expect(JSON.parse(res.body ?? "null")).toEqual({
      chapterId: "c1",
      dayOfWeek: 4,
      time: "19:00",
      address: "123 Main St",
      intervalWeeks: 2,
      startDate: "2026-01-01",
    });
  });

  it("returns null when no rule is set", async () => {
    vi.mocked(meetings.getRecurrence).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/recurrence",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? '"missing"')).toBeNull();
  });
});

describe("PUT /chapters/{chapterId}/recurrence", () => {
  const route = "PUT /chapters/{chapterId}/recurrence";
  const pathParameters = { chapterId: "c1" };

  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { dayOfWeek: 4, time: "19:00", address: "123 Main St" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(meetings.setRecurrence).not.toHaveBeenCalled();
  });

  it("defaults intervalWeeks to 1 and startDate to today when omitted", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));

    try {
      const res = await handler(
        makeEvent({
          routeKey: route,
          claims: asMember,
          pathParameters,
          body: { dayOfWeek: 4, time: "19:00", address: "123 Main St" },
        }),
      );

      expect(res.statusCode).toBe(204);
      expect(meetings.setRecurrence).toHaveBeenCalledWith({
        chapterId: "c1",
        dayOfWeek: 4,
        time: "19:00",
        address: "123 Main St",
        intervalWeeks: 1,
        startDate: "2026-02-01",
        alternateDayOfWeek: null,
        instructions: null,
        rsvpSettings: null,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("passes through an explicit intervalWeeks/startDate for a Leader", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: {
          dayOfWeek: 4,
          time: "19:00",
          address: "123 Main St",
          intervalWeeks: 4,
          startDate: "2026-03-01",
        },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(meetings.setRecurrence).toHaveBeenCalledWith({
      chapterId: "c1",
      dayOfWeek: 4,
      time: "19:00",
      address: "123 Main St",
      intervalWeeks: 4,
      startDate: "2026-03-01",
      alternateDayOfWeek: null,
      instructions: null,
      rsvpSettings: null,
    });
  });

  it("passes an explicit alternateDayOfWeek through for a Leader", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: {
          dayOfWeek: 2,
          time: "19:00",
          address: "123 Main St",
          startDate: "2026-03-03",
          alternateDayOfWeek: 3,
        },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(meetings.setRecurrence).toHaveBeenCalledWith({
      chapterId: "c1",
      dayOfWeek: 2,
      time: "19:00",
      address: "123 Main St",
      intervalWeeks: 1,
      startDate: "2026-03-03",
      alternateDayOfWeek: 3,
      instructions: null,
      rsvpSettings: null,
    });
  });

  it("passes instructions through only when the meetingInstructions flag is on", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, meetingInstructions: true });

    await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: {
          dayOfWeek: 4,
          time: "19:00",
          address: "123 Main St",
          instructions: "Bring a chair",
        },
      }),
    );

    expect(meetings.setRecurrence).toHaveBeenCalledWith(
      expect.objectContaining({ instructions: "Bring a chair" }),
    );
  });

  it("silently drops instructions when the meetingInstructions flag is off", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: {
          dayOfWeek: 4,
          time: "19:00",
          address: "123 Main St",
          instructions: "Bring a chair",
        },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(meetings.setRecurrence).toHaveBeenCalledWith(
      expect.objectContaining({ instructions: null }),
    );
  });
});

describe("GET /chapters/{chapterId}/meetings", () => {
  beforeEach(() => {
    // Ahead of every date below, so they're upcoming.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
    vi.mocked(topics.getEffectiveTopicsInRange).mockResolvedValue(new Map());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
  });

  it("allows a non-member to list meetings (a signed-in visitor previewing the chapter before joining)", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.getMembership).not.toHaveBeenCalled();
  });

  it("returns an empty list rather than erroring for a chapter that doesn't exist", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings",
        claims: asMember,
        pathParameters: { chapterId: "missing" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toEqual([]);
    expect(meetings.listUpcomingMeetings).not.toHaveBeenCalled();
  });

  it("marks a meeting as facilitating for the group's Facilitator, who always counts as attending", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([
      { chapterId: "c1", date: "2026-02-05", time: "19:00", materialized: false } as never,
    ]);
    vi.mocked(meetings.listMeetingSiblingsInRange).mockResolvedValue(noSiblings());
    vi.mocked(meetings.listLeaderIds).mockResolvedValue(["member1"]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(JSON.parse(res.body ?? "[]")[0]).toMatchObject({
      rsvped: true,
      facilitating: true,
      rsvpCount: 1,
    });
  });

  it("allows a member to list meetings, enriched with rsvped and rsvpCount", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([
      {
        chapterId: "c1",
        date: "2026-02-05",
        time: "19:00",
        address: "x",
        source: "manual",
        materialized: true,
        attendanceCount: null,
        photoUrl: null,
        topic: null,
        instructions: null,
        status: "scheduled",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    vi.mocked(meetings.listMeetingSiblingsInRange).mockResolvedValue({
      ...noSiblings(),
      rsvps: ["member1", "u2", "u3"].map((userId) => ({
        chapterId: "c1",
        date: "2026-02-05",
        userId,
        rsvpAt: "x",
      })),
    });
    vi.mocked(meetings.listLeaderIds).mockResolvedValue([]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toEqual([
      {
        ...DEFAULT_RSVP_STATE,
        chapterId: "c1",
        date: "2026-02-05",
        time: "19:00",
        address: "x",
        source: "manual",
        materialized: true,
        attendanceCount: null,
        photoUrl: null,
        topic: null,
        instructions: null,
        status: "scheduled",
        createdAt: "2026-01-01T00:00:00.000Z",
        rsvped: true,
        facilitating: false,
        declined: false,
        rsvpCount: 3,
        effectiveTopic: null,
      },
    ]);
  });

  it("keys each meeting's effectiveTopic by its own week, not today", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([
      {
        chapterId: "c1",
        date: "2026-12-25",
        time: "19:00",
        address: "x",
        source: "recurring",
        materialized: false,
        instructions: null,
        status: "scheduled",
      },
    ]);
    vi.mocked(meetings.listMeetingSiblingsInRange).mockResolvedValue(noSiblings());
    vi.mocked(meetings.listLeaderIds).mockResolvedValue([]);
    vi.mocked(topics.getEffectiveTopicsInRange).mockResolvedValue(
      new Map([
        [
          "2026-W52",
          {
            weekId: "2026-W52",
            imageUrl: "https://media.example/topic.jpg",
            text: "Stoicism",
            jumpOffQuestions: null,
            source: "global" as const,
          },
        ],
      ]),
    );

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(topics.getEffectiveTopicsInRange).toHaveBeenCalledWith("c1", "2026-W52", "2026-W52");
    const [body] = JSON.parse(res.body ?? "[]");
    expect(body.effectiveTopic.text).toBe("Stoicism");
  });

  it("reads every meeting's RSVPs with one range query and the weekly topics with one range read", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue(
      ["2026-02-05", "2026-02-12", "2026-02-13"].map(
        (date) => ({ chapterId: "c1", date, time: "19:00", materialized: false }) as never,
      ),
    );
    vi.mocked(meetings.listMeetingSiblingsInRange).mockResolvedValue({
      ...noSiblings(),
      rsvps: [{ chapterId: "c1", date: "2026-02-12", userId: "u9", rsvpAt: "x" }],
      declines: [{ chapterId: "c1", date: "2026-02-13", userId: "member1", declinedAt: "x" }],
    });
    vi.mocked(meetings.listLeaderIds).mockResolvedValue(["lead1"]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(meetings.listMeetingSiblingsInRange).toHaveBeenCalledTimes(1);
    expect(meetings.listMeetingSiblingsInRange).toHaveBeenCalledWith(
      "c1",
      "2026-02-05",
      "2026-02-13",
    );
    expect(meetings.getRsvp).not.toHaveBeenCalled();
    expect(meetings.countRsvps).not.toHaveBeenCalled();
    expect(topics.getEffectiveTopicsInRange).toHaveBeenCalledTimes(1);
    expect(topics.getEffectiveTopicsInRange).toHaveBeenCalledWith("c1", "2026-W06", "2026-W07");
    expect(topics.getEffectiveTopic).not.toHaveBeenCalled();
    const body = JSON.parse(res.body ?? "[]");
    // The Facilitator counts toward every meeting's RSVP count.
    expect(body.map((m: { rsvpCount: number }) => m.rsvpCount)).toEqual([1, 2, 1]);
    expect(body[2].declined).toBe(true);
    expect(body[0].declined).toBe(false);
  });
});

describe("GET /chapters/{chapterId}/nearby-meetings", () => {
  it("allows a non-member to browse nearby meetings and returns what the repo gives back", async () => {
    vi.mocked(nearbyMeetings.listNearbyMeetings).mockResolvedValue([
      {
        chapterId: "c2",
        chapterName: "Toronto",
        logoUrl: null,
        city: "Toronto",
        country: "Canada",
        distanceKm: 60,
        date: "2026-10-01",
        time: "18:30",
        address: "123 Main St",
        rsvpCount: 4,
        topicText: "Stoicism",
        topicImageUrl: "https://media.example/topic.jpg",
      },
    ]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/nearby-meetings",
        claims: {},
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(nearbyMeetings.listNearbyMeetings).toHaveBeenCalledWith("c1", undefined);
    expect(membership.getMembership).not.toHaveBeenCalled();
    expect(JSON.parse(res.body ?? "[]")).toHaveLength(1);
  });

  it("passes lat/lng through as the origin when the caller's own geolocation is given", async () => {
    vi.mocked(nearbyMeetings.listNearbyMeetings).mockResolvedValue([]);

    await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/nearby-meetings",
        claims: {},
        pathParameters: { chapterId: "c1" },
        queryStringParameters: { lat: "43.65", lng: "-79.38" },
      }),
    );

    expect(nearbyMeetings.listNearbyMeetings).toHaveBeenCalledWith("c1", {
      lat: 43.65,
      lng: -79.38,
    });
  });
});

describe("GET /chapters/{chapterId}/meetings/past", () => {
  beforeEach(() => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
  });

  it("rejects a non-member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings/past",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(meetings.listPastMeetings).not.toHaveBeenCalled();
  });

  it("embeds each meeting's reviews and the caller's own RSVP status", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.listPastMeetings).mockResolvedValue([
      { chapterId: "c1", date: "2026-01-01" } as never,
    ]);
    vi.mocked(meetings.listMeetingSiblingsInRange).mockResolvedValue({
      ...noSiblings(),
      reviews: [
        {
          chapterId: "c1",
          date: "2026-01-01",
          userId: "u1",
          userName: "Alice",
          rating: 5,
          comment: "Great",
        } as never,
      ],
      rsvps: [{ chapterId: "c1", date: "2026-01-01", userId: "member1", rsvpAt: "x" }],
    });
    vi.mocked(meetings.listLeaderIds).mockResolvedValue([]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings/past",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? "[]");
    expect(body[0].reviews).toHaveLength(1);
    expect(body[0].reviews[0].userName).toBe("Alice");
    expect(body[0].rsvped).toBe(true);
  });
});

describe("GET /chapters/{chapterId}/meetings/{date}", () => {
  beforeEach(() => {
    vi.mocked(topicCatalog.listTopics).mockResolvedValue([]);
  });

  const route = "GET /chapters/{chapterId}/meetings/{date}";
  const pathParameters = { chapterId: "c1", date: "2026-02-05" };

  it("returns 404 when nothing is scheduled for that date, with no membership check", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(undefined);

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(404);
    expect(membership.getMembership).not.toHaveBeenCalled();
  });

  it("hides a past meeting (reviews/attendance) from a fully anonymous caller with a 404", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
    try {
      vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
        chapterId: "c1",
        date: "2026-02-05",
        time: "19:00",
        address: "123 Main St",
        source: "manual",
        materialized: true,
        attendanceCount: 12,
        photoUrl: null,
        topic: "Free Will",
        instructions: null,
        status: "scheduled",
        createdAt: "2026-01-01T00:00:00.000Z",
      });

      const res = await handler(makeEvent({ routeKey: route, claims: {}, pathParameters }));

      expect(res.statusCode).toBe(404);
      expect(reviews.listReviewsForMeeting).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("still shows an upcoming meeting to a fully anonymous caller", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
    try {
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
        chapterId: "c1",
        date: "2026-02-05",
        time: "19:00",
        address: "123 Main St",
        source: "manual",
        materialized: true,
        attendanceCount: null,
        photoUrl: null,
        topic: "Free Will",
        instructions: null,
        status: "scheduled",
        createdAt: "2026-01-01T00:00:00.000Z",
      });
      vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
      vi.mocked(meetings.countRsvps).mockResolvedValue(0);
      vi.mocked(reviews.listReviewsForMeeting).mockResolvedValue([]);

      const res = await handler(makeEvent({ routeKey: route, claims: {}, pathParameters }));

      expect(res.statusCode).toBe(200);
      // ...but not where: that's for signed-in users only.
      const body = JSON.parse(res.body ?? "{}");
      expect(body.address).toBe("");
      expect(body.instructions).toBeNull();
      expect(body.locationName).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("redacts jumpOffQuestions from the effective-topic fallback for a fully anonymous caller", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
    try {
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
        chapterId: "c1",
        date: "2026-02-05",
        time: "19:00",
        address: "123 Main St",
        source: "recurring",
        materialized: false,
        instructions: null,
        status: "scheduled",
      });
      vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
      vi.mocked(meetings.countRsvps).mockResolvedValue(0);
      vi.mocked(reviews.listReviewsForMeeting).mockResolvedValue([]);
      vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
        weekId: "2026-W06",
        imageUrl: "https://x",
        text: "Free Will",
        jumpOffQuestions: "Do you feel free?",
        source: "global",
      });

      const res = await handler(makeEvent({ routeKey: route, claims: {}, pathParameters }));

      const body = JSON.parse(res.body ?? "{}");
      expect(body.effectiveTopic.text).toBe("Free Will");
      expect(body.effectiveTopic.jumpOffQuestions).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns the meeting enriched with rsvped, rsvpCount, and reviews - skipping the effective-topic lookup since it already has its own topic", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      address: "123 Main St",
      source: "manual",
      materialized: true,
      attendanceCount: null,
      photoUrl: null,
      topic: "Free Will",
      instructions: null,
      status: "scheduled",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    vi.mocked(meetings.getRsvp).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      userId: "member1",
      rsvpAt: "x",
    });
    vi.mocked(meetings.countRsvps).mockResolvedValue(2);
    vi.mocked(reviews.listReviewsForMeeting).mockResolvedValue([]);

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({
      ...DEFAULT_RSVP_STATE,
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      address: "123 Main St",
      source: "manual",
      materialized: true,
      attendanceCount: null,
      photoUrl: null,
      topic: "Free Will",
      instructions: null,
      status: "scheduled",
      createdAt: "2026-01-01T00:00:00.000Z",
      rsvped: true,
      facilitating: false,
      declined: false,
      rsvpCount: 2,
      reviews: [],
      effectiveTopic: null,
      topicDetail: null,
    });
    expect(topics.getEffectiveTopic).not.toHaveBeenCalled();
  });

  it("includes the meeting's own topic details from the catalog (matched by name), without jumpOffQuestions for an anonymous caller", async () => {
    const future = { chapterId: "c1", date: "2099-02-05" };
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      chapterId: "c1",
      date: "2099-02-05",
      materialized: true,
      topic: "free will ",
    } as never);
    vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
    vi.mocked(meetings.countRsvps).mockResolvedValue(0);
    vi.mocked(reviews.listReviewsForMeeting).mockResolvedValue([]);
    vi.mocked(topicCatalog.listTopics).mockResolvedValue([
      {
        slug: "free-will",
        name: "Free Will",
        imageUrl: "https://img/fw.png",
        jumpOffQuestions: "What would change your mind?",
      } as never,
    ]);

    const member = JSON.parse(
      (await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters: future })))
        .body ?? "{}",
    );
    expect(member.topicDetail).toEqual({
      imageUrl: "https://img/fw.png",
      jumpOffQuestions: "What would change your mind?",
    });

    const anon = JSON.parse(
      (await handler(makeEvent({ routeKey: route, claims: {}, pathParameters: future }))).body ??
        "{}",
    );
    expect(anon.topicDetail.jumpOffQuestions).toBeNull();
  });

  it("falls back to that week's effective topic when the meeting has no topic of its own", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      address: "123 Main St",
      source: "recurring",
      materialized: false,
      instructions: null,
      status: "scheduled",
    });
    vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
    vi.mocked(meetings.countRsvps).mockResolvedValue(0);
    vi.mocked(reviews.listReviewsForMeeting).mockResolvedValue([]);
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://example.com/topic.jpg",
      text: "Boundaries in Relationships",
      jumpOffQuestions: "1. What is a boundary?",
      source: "global",
    });

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? "{}");
    expect(body.effectiveTopic).toEqual({
      weekId: "2026-W06",
      imageUrl: "https://example.com/topic.jpg",
      text: "Boundaries in Relationships",
      jumpOffQuestions: "1. What is a boundary?",
      source: "global",
    });
    // 2026-02-05 falls in ISO week 2026-W06 - looked up by the meeting's
    // own date, not "today", so a past or future meeting still resolves
    // the topic that was actually live during its own week.
    expect(topics.getEffectiveTopic).toHaveBeenCalledWith("c1", "2026-W06");
  });

  it("has no effective topic when nothing's been published for that meeting's week either", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      address: "123 Main St",
      source: "manual",
      materialized: true,
      attendanceCount: null,
      photoUrl: null,
      topic: null,
      instructions: null,
      status: "scheduled",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
    vi.mocked(meetings.countRsvps).mockResolvedValue(0);
    vi.mocked(reviews.listReviewsForMeeting).mockResolvedValue([]);
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue(undefined);

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    const body = JSON.parse(res.body ?? "{}");
    expect(body.effectiveTopic).toBeNull();
  });

  describe("photoUrl (the post-meeting attendance photo)", () => {
    function meetingWithPhoto() {
      return {
        chapterId: "c1",
        date: "2026-02-05",
        time: "19:00",
        address: "123 Main St",
        source: "manual" as const,
        materialized: true as const,
        attendanceCount: 12,
        photoUrl: "https://photos/attendance.jpg",
        topic: null,
        instructions: null,
        status: "scheduled" as const,
        createdAt: "2026-01-01T00:00:00.000Z",
      };
    }

    beforeEach(() => {
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meetingWithPhoto());
      vi.mocked(meetings.countRsvps).mockResolvedValue(1);
      vi.mocked(reviews.listReviewsForMeeting).mockResolvedValue([]);
    });

    it("redacts it from a Member who didn't RSVP", async () => {
      vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
      vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

      const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

      expect(JSON.parse(res.body ?? "{}").photoUrl).toBeNull();
    });

    it("keeps it for a Member who RSVP'd, without needing a membership lookup", async () => {
      vi.mocked(meetings.getRsvp).mockResolvedValue({
        chapterId: "c1",
        date: "2026-02-05",
        userId: "member1",
        rsvpAt: "x",
      });

      const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

      expect(JSON.parse(res.body ?? "{}").photoUrl).toBe("https://photos/attendance.jpg");
      expect(membership.getMembership).not.toHaveBeenCalled();
    });

    it("keeps it for a Leader of this chapter, even without an RSVP", async () => {
      vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
      vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));

      const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

      expect(JSON.parse(res.body ?? "{}").photoUrl).toBe("https://photos/attendance.jpg");
    });

    it("keeps it for an Admin, without needing a membership lookup", async () => {
      vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);

      const res = await handler(makeEvent({ routeKey: route, claims: asAdmin, pathParameters }));

      expect(JSON.parse(res.body ?? "{}").photoUrl).toBe("https://photos/attendance.jpg");
      expect(membership.getMembership).not.toHaveBeenCalled();
    });

    it("redacts it from a fully anonymous caller browsing a future meeting's shared link", async () => {
      vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
        ...meetingWithPhoto(),
        date: "2099-02-05",
      });
      vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
      vi.mocked(membership.getMembership).mockResolvedValue(undefined);

      const res = await handler(
        makeEvent({
          routeKey: route,
          claims: {},
          pathParameters: { chapterId: "c1", date: "2099-02-05" },
        }),
      );

      expect(JSON.parse(res.body ?? "{}").photoUrl).toBeNull();
    });
  });
});

describe("DELETE /chapters/{chapterId}/meetings/{date}", () => {
  const route = "DELETE /chapters/{chapterId}/meetings/{date}";

  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters: { chapterId: "c1", date: "2026-02-05" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(meetings.cancelMeeting).not.toHaveBeenCalled();
  });

  it("rejects canceling a past meeting with 400, even for a Leader", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      materialized: true,
    } as never);
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));

    try {
      const res = await handler(
        makeEvent({
          routeKey: route,
          claims: asMember,
          pathParameters: { chapterId: "c1", date: "2026-02-05" },
        }),
      );

      expect(res.statusCode).toBe(400);
      expect(meetings.cancelMeeting).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels an upcoming meeting, records an audit entry, and notifies every RSVP'd member except the actor", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.cancelMeeting).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      address: "x",
      source: "manual",
      attendanceCount: null,
      photoUrl: null,
      topic: null,
      instructions: null,
      status: "canceled",
      createdAt: "x",
    });
    vi.mocked(meetings.listRsvps).mockResolvedValue([
      { chapterId: "c1", date: "2026-02-05", userId: "member1", rsvpAt: "x" }, // the actor
      { chapterId: "c1", date: "2026-02-05", userId: "member2", rsvpAt: "x" },
    ]);
    vi.mocked(chapters.getChapter).mockResolvedValue({
      name: "Vancouver",
    } as Awaited<ReturnType<typeof chapters.getChapter>>);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));

    try {
      const res = await handler(
        makeEvent({
          routeKey: route,
          claims: asMember,
          pathParameters: { chapterId: "c1", date: "2026-02-05" },
        }),
      );

      expect(res.statusCode).toBe(204);
      expect(meetings.cancelMeeting).toHaveBeenCalledWith("c1", "2026-02-05");
      expect(audit.record).toHaveBeenCalledWith("member1", "meeting.cancel", "c1:2026-02-05");
      expect(notifications.createNotification).toHaveBeenCalledTimes(1);
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "member2",
          type: "meeting_canceled",
          title: "Vancouver's meeting on 2026-02-05 was canceled",
          link: "/chapters/c1/meetings/2026-02-05",
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("PUT /chapters/{chapterId}/meetings/{date}", () => {
  const route = "PUT /chapters/{chapterId}/meetings/{date}";

  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters: { chapterId: "c1", date: "2026-02-05" },
        body: { time: "20:00" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(meetings.updateMeetingDetails).not.toHaveBeenCalled();
  });

  it("rejects editing a past meeting with 400, even for a Leader", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      materialized: true,
    } as never);
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));

    try {
      const res = await handler(
        makeEvent({
          routeKey: route,
          claims: asMember,
          pathParameters: { chapterId: "c1", date: "2026-02-05" },
          body: { time: "20:00" },
        }),
      );

      expect(res.statusCode).toBe(400);
      expect(meetings.updateMeetingDetails).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("sets and clears the meeting's own image", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.updateMeetingDetails).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      status: "scheduled",
    } as never);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));

    try {
      for (const [imageUrl, saved] of [
        ["https://media/m.jpg", "https://media/m.jpg"],
        [null, null],
      ] as const) {
        const res = await handler(
          makeEvent({
            routeKey: route,
            claims: asMember,
            pathParameters: { chapterId: "c1", date: "2026-02-05" },
            body: { imageUrl },
          }),
        );
        expect(res.statusCode).toBe(200);
        expect(meetings.updateMeetingDetails).toHaveBeenLastCalledWith("c1", "2026-02-05", {
          imageUrl: saved,
        });
      }
      // A new picture isn't news to the people attending.
      expect(notifications.createNotification).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("notifies RSVP'd members for a topic-only or instructions-only edit, not just time/address", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.updateMeetingDetails).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      status: "scheduled",
    } as never);
    vi.mocked(meetings.listRsvps).mockResolvedValue([
      { chapterId: "c1", date: "2026-02-05", userId: "member2", rsvpAt: "x" },
    ]);
    vi.mocked(chapters.getChapter).mockResolvedValue({
      name: "Vancouver",
    } as Awaited<ReturnType<typeof chapters.getChapter>>);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));

    try {
      for (const body of [{ topic: "Free Will" }, { instructions: "Ring the bell" }]) {
        vi.mocked(notifications.createNotification).mockClear();
        await handler(
          makeEvent({
            routeKey: route,
            claims: asMember,
            pathParameters: { chapterId: "c1", date: "2026-02-05" },
            body,
          }),
        );
        expect(notifications.createNotification).toHaveBeenCalledWith(
          expect.objectContaining({ userId: "member2" }),
        );
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves the meeting to a new date, with topic, and tells RSVP'd members where it went", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.moveMeeting).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-07",
      time: "19:00",
      address: "123 Main St",
      status: "scheduled",
    } as never);
    vi.mocked(meetings.getMeeting).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      status: "canceled",
      movedTo: "2026-02-07",
    } as never);
    vi.mocked(meetings.listRsvps).mockResolvedValue([
      { chapterId: "c1", date: "2026-02-07", userId: "member2", rsvpAt: "x" },
    ]);
    vi.mocked(chapters.getChapter).mockResolvedValue({
      name: "Vancouver",
    } as Awaited<ReturnType<typeof chapters.getChapter>>);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));

    try {
      const res = await handler(
        makeEvent({
          routeKey: route,
          claims: asMember,
          pathParameters: { chapterId: "c1", date: "2026-02-05" },
          body: { date: "2026-02-07", topic: "  Free Will " },
        }),
      );

      expect(res.statusCode).toBe(200);
      expect(meetings.moveMeeting).toHaveBeenCalledWith("c1", "2026-02-05", "2026-02-07", {
        topic: "Free Will",
      });
      expect(meetings.updateMeetingDetails).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        "member1",
        "meeting.move",
        "c1:2026-02-05->2026-02-07",
      );
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "member2",
          title: "Vancouver's meeting on 2026-02-05 moved to 2026-02-07",
          link: "/chapters/c1/meetings/2026-02-07",
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("updates the meeting and notifies every RSVP'd member except the actor", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.updateMeetingDetails).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "20:00",
      address: "456 New St",
      source: "manual",
      attendanceCount: null,
      photoUrl: null,
      topic: null,
      instructions: null,
      status: "scheduled",
      createdAt: "x",
    });
    vi.mocked(meetings.listRsvps).mockResolvedValue([
      { chapterId: "c1", date: "2026-02-05", userId: "member2", rsvpAt: "x" },
    ]);
    vi.mocked(chapters.getChapter).mockResolvedValue({
      name: "Vancouver",
    } as Awaited<ReturnType<typeof chapters.getChapter>>);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));

    try {
      const res = await handler(
        makeEvent({
          routeKey: route,
          claims: asMember,
          pathParameters: { chapterId: "c1", date: "2026-02-05" },
          body: { time: "20:00", address: "456 New St" },
        }),
      );

      expect(res.statusCode).toBe(200);
      expect(meetings.updateMeetingDetails).toHaveBeenCalledWith("c1", "2026-02-05", {
        time: "20:00",
        address: "456 New St",
      });
      expect(audit.record).toHaveBeenCalledWith("member1", "meeting.update", "c1:2026-02-05");
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "member2",
          type: "meeting_changed",
          title: "Vancouver's meeting on 2026-02-05 was updated",
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("saves special instructions even when the meetingInstructions flag is off (that flag only gates the schedule forms)", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.updateMeetingDetails).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      time: "19:00",
      address: "x",
      source: "manual",
      attendanceCount: null,
      photoUrl: null,
      topic: null,
      instructions: null,
      status: "scheduled",
      createdAt: "x",
    });
    vi.mocked(meetings.listRsvps).mockResolvedValue([]);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));

    try {
      await handler(
        makeEvent({
          routeKey: route,
          claims: asMember,
          pathParameters: { chapterId: "c1", date: "2026-02-05" },
          body: { instructions: "Ring the bell" },
        }),
      );

      expect(meetings.updateMeetingDetails).toHaveBeenCalledWith("c1", "2026-02-05", {
        instructions: "Ring the bell",
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("POST /chapters/{chapterId}/meetings/{date}/review", () => {
  it("rejects a non-member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/review",
        claims: asMember,
        pathParameters: { chapterId: "c1", date: "2026-01-01" },
        body: { rating: 5, comment: "Great" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(reviews.submitReview).not.toHaveBeenCalled();
  });

  it("rejects a member who hasn't RSVP'd with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/review",
        claims: asMember,
        pathParameters: { chapterId: "c1", date: "2026-01-01" },
        body: { rating: 5, comment: "Great" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(reviews.submitReview).not.toHaveBeenCalled();
  });

  it.each([0, 6, 2.5, "x"])(
    "rejects an out-of-range or non-integer rating (%s) with 400",
    async (rating) => {
      vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
      vi.mocked(meetings.getRsvp).mockResolvedValue({
        chapterId: "c1",
        date: "2026-01-01",
        userId: "member1",
        rsvpAt: "x",
      });

      const res = await handler(
        makeEvent({
          routeKey: "POST /chapters/{chapterId}/meetings/{date}/review",
          claims: asMember,
          pathParameters: { chapterId: "c1", date: "2026-01-01" },
          body: { rating, comment: "x" },
        }),
      );

      expect(res.statusCode).toBe(400);
      expect(reviews.submitReview).not.toHaveBeenCalled();
    },
  );

  it("submits the review as this user with their display name", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.getRsvp).mockResolvedValue({
      chapterId: "c1",
      date: "2026-01-01",
      userId: "member1",
      rsvpAt: "x",
    });
    vi.mocked(reviews.submitReview).mockResolvedValue({
      chapterId: "c1",
      date: "2026-01-01",
      userId: "member1",
      userName: "Member",
      rating: 4,
      comment: "Good session",
      createdAt: "x",
      updatedAt: "x",
    });

    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/review",
        claims: asMember,
        pathParameters: { chapterId: "c1", date: "2026-01-01" },
        body: { rating: 4, comment: "Good session" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(reviews.submitReview).toHaveBeenCalledWith(
      "c1",
      "2026-01-01",
      "member1",
      "Member",
      4,
      "Good session",
    );
  });

  it("refuses to change an existing review with 409", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(meetings.getRsvp).mockResolvedValue({
      chapterId: "c1",
      date: "2026-01-01",
      userId: "member1",
      rsvpAt: "x",
    });
    vi.mocked(reviews.getReview).mockResolvedValue({ rating: 3 } as never);

    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/review",
        claims: asMember,
        pathParameters: { chapterId: "c1", date: "2026-01-01" },
        body: { rating: 5, comment: "edited" },
      }),
    );

    expect(res.statusCode).toBe(409);
    expect(reviews.submitReview).not.toHaveBeenCalled();
  });
});

describe("POST /chapters/{chapterId}/meetings/{date}/review/dismiss", () => {
  it("records the dismissal for a member", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue({ role: "member" } as never);

    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/review/dismiss",
        claims: asMember,
        pathParameters: { chapterId: "c1", date: "2026-01-15" },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(reviews.dismissReview).toHaveBeenCalledWith("c1", "2026-01-15", "member1");
  });
});
