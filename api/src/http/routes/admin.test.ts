import { beforeEach, describe, expect, it, vi } from "vitest";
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
import * as profile from "../../profile/repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as users from "../../admin/users-repo.js";
import * as topics from "../../topics/repo.js";
import * as geocode from "../../geocode/geocode.js";
import * as flags from "../../flags/repo.js";
import * as notifications from "../../notifications/repo.js";
import { handler } from "../handler.js";
import {
  makeEvent,
  asAdmin,
  asMember,
  ALL_FLAGS_OFF,
  resetRouteMocks,
  chapterFixture,
} from "./test-setup.js";

beforeEach(resetRouteMocks);

describe("GET /admin/audit-log", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(makeEvent({ routeKey: "GET /admin/audit-log", claims: asMember }));
    expect(res.statusCode).toBe(403);
    expect(audit.list).not.toHaveBeenCalled();
  });
});

describe("GET /admin/users/{sub}", () => {
  const route = "GET /admin/users/{sub}";
  const pathParameters = { sub: "u2" };

  it("rejects a non-Admin with 403", async () => {
    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));
    expect(res.statusCode).toBe(403);
    expect(users.getUserSummary).not.toHaveBeenCalled();
  });

  it("404s when the member has no account", async () => {
    vi.mocked(users.getUserSummary).mockResolvedValue(undefined);
    const res = await handler(makeEvent({ routeKey: route, claims: asAdmin, pathParameters }));
    expect(res.statusCode).toBe(404);
  });

  it("returns the profile, every group with role, and the meetings they're down for", async () => {
    vi.mocked(users.getUserSummary).mockResolvedValue({
      sub: "u2",
      displayName: "Ada Lovelace",
      email: "ada@x.com",
    } as never);
    vi.mocked(membership.listMemberships).mockResolvedValue([
      { chapterId: "c1", userId: "u2", role: "leader", joinedAt: "2026-01-01" } as never,
      { chapterId: "c2", userId: "u2", role: "member", joinedAt: "2026-02-01" } as never,
    ]);
    vi.mocked(chapters.getChapter).mockImplementation((id) =>
      Promise.resolve({
        id,
        name: id === "c1" ? "Vancouver" : "Athlone",
        city: "x",
        country: id === "c1" ? "Canada" : "Ireland",
      } as never),
    );
    vi.mocked(meetings.listUpcomingMeetings).mockImplementation((id) =>
      Promise.resolve([
        {
          chapterId: id,
          date: id === "c1" ? "2026-10-08" : "2026-10-06",
          time: "18:30",
          address: "a",
        },
      ] as never),
    );
    vi.mocked(meetings.listPastMeetings).mockImplementation((id) =>
      Promise.resolve(
        id === "c2"
          ? ([{ chapterId: id, date: "2026-09-29", time: "19:00", attendanceCount: 7 }] as never)
          : [],
      ),
    );
    // Down for Vancouver's (as Facilitator) and Athlone's past one, not Athlone's upcoming.
    vi.mocked(meetings.getRsvp).mockImplementation((chapterId, date) =>
      Promise.resolve(
        chapterId === "c1"
          ? ({ userId: "u2", facilitator: true } as never)
          : date === "2026-09-29"
            ? ({ userId: "u2" } as never)
            : undefined,
      ),
    );

    const res = await handler(makeEvent({ routeKey: route, claims: asAdmin, pathParameters }));

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? "{}");
    expect(body.user.email).toBe("ada@x.com");
    expect(
      body.groups.map((g: { chapterName: string; role: string }) => [g.chapterName, g.role]),
    ).toEqual([
      ["Athlone", "member"],
      ["Vancouver", "leader"],
    ]);
    expect(body.upcoming).toEqual([
      expect.objectContaining({ chapterName: "Vancouver", date: "2026-10-08", facilitating: true }),
    ]);
    expect(body.past).toEqual([
      expect.objectContaining({ chapterName: "Athlone", date: "2026-09-29", attendanceCount: 7 }),
    ]);
  });
});

describe("GET /admin/users", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(makeEvent({ routeKey: "GET /admin/users", claims: asMember }));
    expect(res.statusCode).toBe(403);
  });

  it("lists every user when no email query param is given", async () => {
    vi.mocked(users.listAllUsers).mockResolvedValue([
      {
        sub: "u1",
        email: "a@x.com",
        phone: "",
        displayName: "Alice",
        profilePictureUrl: null,
        isAdmin: false,
        isLeader: false,
        testNewUser: false,
        createdAt: "2026-01-01",
        signUpPlatform: null,
        chapterIds: [],
        leaderChapterIds: [],
        meetingsAttended: 0,
      },
    ]);

    const res = await handler(makeEvent({ routeKey: "GET /admin/users", claims: asAdmin }));

    expect(res.statusCode).toBe(200);
    expect(users.listAllUsers).toHaveBeenCalled();
    expect(users.findUserByEmail).not.toHaveBeenCalled();
  });

  it("looks up a single user by email when the query param is given", async () => {
    vi.mocked(users.findUserByEmail).mockResolvedValue({ sub: "u1", email: "a@x.com" });

    const res = await handler(
      makeEvent({
        routeKey: "GET /admin/users",
        claims: asAdmin,
        queryStringParameters: { email: "a@x.com" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(users.listAllUsers).not.toHaveBeenCalled();
  });
});

describe("PUT /admin/users/{sub}/admin", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/users/{sub}/admin",
        claims: asMember,
        pathParameters: { sub: "u1" },
      }),
    );
    expect(res.statusCode).toBe(403);
    expect(users.setAdminStatus).not.toHaveBeenCalled();
  });

  it("grants Admin and records an audit entry", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/users/{sub}/admin",
        claims: asAdmin,
        pathParameters: { sub: "u1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(users.setAdminStatus).toHaveBeenCalledWith("u1", true);
    expect(audit.record).toHaveBeenCalledWith("admin1", "admin.grant", "u1");
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        type: "role_elevated",
        title: "You're now an Admin",
      }),
    );
  });
});

describe("DELETE /admin/users/{sub}/admin", () => {
  it("refuses to let an Admin remove their own Admin access", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /admin/users/{sub}/admin",
        claims: asAdmin,
        pathParameters: { sub: "admin1" },
      }),
    );

    expect(res.statusCode).toBe(400);
    expect(users.setAdminStatus).not.toHaveBeenCalled();
  });

  it("revokes another user's Admin status and records an audit entry", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /admin/users/{sub}/admin",
        claims: asAdmin,
        pathParameters: { sub: "u2" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(users.setAdminStatus).toHaveBeenCalledWith("u2", false);
    expect(audit.record).toHaveBeenCalledWith("admin1", "admin.revoke", "u2");
  });
});

describe("PUT /admin/users/{sub}/test-new-user", () => {
  const route = "PUT /admin/users/{sub}/test-new-user";
  const pathParameters = { sub: "u2" };

  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { value: true } }),
    );

    expect(res.statusCode).toBe(403);
    expect(membership.listMemberships).not.toHaveBeenCalled();
  });

  it("turning it on leaves every chapter, cancels upcoming RSVPs in each, and sets the flag", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "u2",
        role: "member",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
      {
        chapterId: "c2",
        userId: "u2",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
    vi.mocked(meetings.listUpcomingMeetings).mockImplementation((chapterId) =>
      Promise.resolve(
        chapterId === "c1"
          ? [
              {
                chapterId: "c1",
                date: "2026-03-01",
                time: "19:00",
                address: "x",
                source: "manual",
                materialized: true,
                attendanceCount: null,
                photoUrl: null,
                topic: null,
                instructions: null,
                status: "scheduled",
                createdAt: "x",
              },
            ]
          : [],
      ),
    );
    vi.mocked(meetings.getRsvp).mockResolvedValue({
      chapterId: "c1",
      date: "2026-03-01",
      userId: "u2",
      rsvpAt: "x",
    });

    const res = await handler(
      makeEvent({ routeKey: route, claims: asAdmin, pathParameters, body: { value: true } }),
    );

    expect(res.statusCode).toBe(200);
    expect(meetings.cancelRsvp).toHaveBeenCalledWith("c1", "2026-03-01", "u2");
    expect(membership.leaveChapter).toHaveBeenCalledWith("c1", "u2");
    expect(membership.leaveChapter).toHaveBeenCalledWith("c2", "u2");
    expect(profile.setTestNewUser).toHaveBeenCalledWith("u2", true);
    expect(profile.clearOnboardingCompleted).toHaveBeenCalledWith("u2");
    expect(audit.record).toHaveBeenCalledWith("admin1", "user.test-new-user.set", "u2");
  });

  it("turning it off only clears the flag, without touching memberships", async () => {
    const res = await handler(
      makeEvent({ routeKey: route, claims: asAdmin, pathParameters, body: { value: false } }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.listMemberships).not.toHaveBeenCalled();
    expect(membership.leaveChapter).not.toHaveBeenCalled();
    expect(profile.setTestNewUser).toHaveBeenCalledWith("u2", false);
    expect(audit.record).toHaveBeenCalledWith("admin1", "user.test-new-user.clear", "u2");
  });

  it("skips cancelRsvp for an upcoming meeting the user never RSVP'd to", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "u2",
        role: "member",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([
      {
        chapterId: "c1",
        date: "2026-03-01",
        time: "19:00",
        address: "x",
        source: "manual",
        materialized: true,
        attendanceCount: null,
        photoUrl: null,
        topic: null,
        instructions: null,
        status: "scheduled",
        createdAt: "x",
      },
    ]);
    vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);

    await handler(
      makeEvent({ routeKey: route, claims: asAdmin, pathParameters, body: { value: true } }),
    );

    expect(meetings.cancelRsvp).not.toHaveBeenCalled();
    expect(membership.leaveChapter).toHaveBeenCalledWith("c1", "u2");
  });
});

describe("GET /admin/users", () => {
  it("rejects a malformed email with 400 without calling Cognito", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "GET /admin/users",
        claims: asAdmin,
        queryStringParameters: { email: 'a"b@example.com' },
      }),
    );
    expect(res.statusCode).toBe(400);
    expect(users.findUserByEmail).not.toHaveBeenCalled();
  });

  it("returns 404 when no user matches", async () => {
    vi.mocked(users.findUserByEmail).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /admin/users",
        claims: asAdmin,
        queryStringParameters: { email: "nobody@example.com" },
      }),
    );

    expect(res.statusCode).toBe(404);
  });
});

describe("GET /admin/meetings", () => {
  beforeEach(() => {
    vi.mocked(chapters.listChapters).mockResolvedValue([]);
    vi.mocked(meetings.listVirtualOccurrencesInRange).mockResolvedValue([]);
    // hasMeetingStarted (the rsvpCount switch below) needs each row's own
    // chapter - defaults to UTC for every id unless a test overrides it.
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
    vi.mocked(topics.getChapterOverrides).mockResolvedValue(new Map());
  });

  it("shows a selected-groups topic over the global one for this week's meetings", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
    try {
      vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
        { chapterId: "c1", date: "2026-02-12", time: "19:00", topic: null } as never,
        { chapterId: "c2", date: "2026-02-12", time: "19:00", topic: null } as never,
      ]);
      vi.mocked(meetings.countRsvps).mockResolvedValue(0);
      vi.mocked(topics.getGlobalTopic).mockResolvedValue({ text: "Free will" } as never);
      vi.mocked(topics.getChapterOverrides).mockResolvedValue(
        new Map([["c2", { chapterId: "c2", text: "Justice" } as never]]),
      );

      const res = await handler(
        makeEvent({
          routeKey: "GET /admin/meetings",
          claims: asAdmin,
          queryStringParameters: { from: "2026-02-10", to: "2026-02-14" },
        }),
      );

      const body = JSON.parse(res.body ?? "[]") as { chapterId: string; weeklyTopic: string }[];
      expect(Object.fromEntries(body.map((m) => [m.chapterId, m.weeklyTopic]))).toEqual({
        c1: "Free will",
        c2: "Justice",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("includes not-yet-materialized recurring occurrences for active chapters in an upcoming range, with 0 RSVPs", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
    try {
      vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
        { chapterId: "c1", date: "2026-02-12", time: "19:00" } as never,
      ]);
      vi.mocked(meetings.countRsvps).mockResolvedValue(2);
      vi.mocked(chapters.listChapters).mockResolvedValue([
        { id: "c1", status: "active" } as never,
        { id: "c2", status: "inactive" } as never,
      ]);
      vi.mocked(meetings.listVirtualOccurrencesInRange).mockResolvedValue([
        { chapterId: "c1", date: "2026-02-19", time: "19:00", materialized: false } as never,
      ]);

      const res = await handler(
        makeEvent({
          routeKey: "GET /admin/meetings",
          claims: asAdmin,
          queryStringParameters: { from: "2026-02-10", to: "2026-03-10" },
        }),
      );

      expect(meetings.listVirtualOccurrencesInRange).toHaveBeenCalledWith(
        ["c1"],
        "2026-02-10",
        "2026-03-10",
        new Set(["c1#2026-02-12"]),
      );
      const body = JSON.parse(res.body ?? "[]");
      expect(body.map((m: { date: string; rsvpCount: number }) => [m.date, m.rsvpCount])).toEqual([
        ["2026-02-19", 0],
        ["2026-02-12", 2],
      ]);
      expect(meetings.countRsvps).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects a non-Admin with 403", async () => {
    const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asMember }));

    expect(res.statusCode).toBe(403);
    expect(meetings.listMeetingsInRange).not.toHaveBeenCalled();
  });

  it("defaults to the last 90 days when no range is given, sorted most-recent-first", async () => {
    vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
      { chapterId: "c1", date: "2026-01-01", time: "19:00" } as never,
      { chapterId: "c2", date: "2026-02-01", time: "19:00" } as never,
    ]);

    const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? "[]");
    expect(body.map((m: { date: string }) => m.date)).toEqual(["2026-02-01", "2026-01-01"]);
  });

  it("honors an explicit from/to range", async () => {
    vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([]);

    await handler(
      makeEvent({
        routeKey: "GET /admin/meetings",
        claims: asAdmin,
        queryStringParameters: { from: "2026-01-01", to: "2026-01-31" },
      }),
    );

    expect(meetings.listMeetingsInRange).toHaveBeenCalledWith("2026-01-01", "2026-01-31");
  });

  it("enriches an upcoming meeting with its RSVP count - the meaningful number for AdminMeetings.tsx's upcoming view, where attendanceCount is always still null", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
    try {
      vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
        { chapterId: "c1", date: "2026-02-15", time: "19:00" } as never,
        { chapterId: "c2", date: "2026-03-01", time: "19:00" } as never,
      ]);
      vi.mocked(meetings.countRsvps).mockImplementation((chapterId) =>
        Promise.resolve(chapterId === "c1" ? 3 : 5),
      );

      const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

      const body = JSON.parse(res.body ?? "[]");
      expect(body.map((m: { chapterId: string; rsvpCount: number }) => m.rsvpCount)).toEqual([
        5, 3,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips the RSVP-count query entirely for a past meeting whose attendance was already reported - a wide historical range can cover thousands of them, and their RSVPs aren't shown once attendance is known", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
    try {
      vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
        { chapterId: "c1", date: "2026-01-01", time: "19:00", attendanceCount: 12 } as never,
      ]);
      const countRsvps = vi.mocked(meetings.countRsvps);

      const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

      const body = JSON.parse(res.body ?? "[]");
      expect(body[0].rsvpCount).toBe(0);
      expect(countRsvps).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to the RSVP count for a past meeting whose attendance hasn't been reported yet, so AdminPastMeetings.tsx has something to show", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
    try {
      vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
        { chapterId: "c1", date: "2026-01-01", time: "19:00", attendanceCount: null } as never,
      ]);
      vi.mocked(meetings.countRsvps).mockResolvedValue(7);

      const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

      const body = JSON.parse(res.body ?? "[]");
      expect(body[0].rsvpCount).toBe(7);
      expect(meetings.countRsvps).toHaveBeenCalledWith("c1", "2026-01-01");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("weeklyTopic (the global topic, for a meeting with none of its own)", () => {
    it("fills it in for a meeting with no topic of its own, in the current ISO week", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-02-10T12:00:00Z")); // Tuesday, 2026-W07
      try {
        vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
          { chapterId: "c1", date: "2026-02-12", time: "19:00", topic: null } as never, // same week
        ]);
        vi.mocked(meetings.countRsvps).mockResolvedValue(0);
        vi.mocked(topics.getGlobalTopic).mockResolvedValue({
          weekId: "2026-W07",
          imageUrl: "https://x",
          text: "Free Will",
          jumpOffQuestions: null,
          publishedBy: "admin1",
          publishedAt: "x",
        });

        const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

        expect(topics.getGlobalTopic).toHaveBeenCalledWith("2026-W07");
        expect(JSON.parse(res.body ?? "[]")[0].weeklyTopic).toBe("Free Will");
      } finally {
        vi.useRealTimers();
      }
    });

    it("leaves it null for a meeting further out, whose week has no published topic yet", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
      try {
        vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
          { chapterId: "c1", date: "2026-02-20", time: "19:00", topic: null } as never, // a later week
        ]);
        vi.mocked(meetings.countRsvps).mockResolvedValue(0);
        vi.mocked(topics.getGlobalTopic).mockResolvedValue({
          weekId: "2026-W07",
          imageUrl: "https://x",
          text: "Free Will",
          jumpOffQuestions: null,
          publishedBy: "admin1",
          publishedAt: "x",
        });

        const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

        expect(JSON.parse(res.body ?? "[]")[0].weeklyTopic).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("leaves it null for a meeting that already has its own topic - that's what it overrides", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
      try {
        vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
          { chapterId: "c1", date: "2026-02-12", time: "19:00", topic: "Determinism" } as never,
        ]);
        vi.mocked(meetings.countRsvps).mockResolvedValue(0);
        vi.mocked(topics.getGlobalTopic).mockResolvedValue({
          weekId: "2026-W07",
          imageUrl: "https://x",
          text: "Free Will",
          jumpOffQuestions: null,
          publishedBy: "admin1",
          publishedAt: "x",
        });

        const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

        const body = JSON.parse(res.body ?? "[]")[0];
        expect(body.topic).toBe("Determinism");
        expect(body.weeklyTopic).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("hasStarted", () => {
    it("is true for a meeting whose real start has passed, false for one that hasn't - AdminMeetingsView.tsx filters by this, not by date", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
      try {
        vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
          { chapterId: "c1", date: "2026-02-05", time: "19:00" } as never, // past
          { chapterId: "c2", date: "2026-02-15", time: "19:00" } as never, // upcoming
        ]);
        vi.mocked(meetings.countRsvps).mockResolvedValue(0);

        const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

        const body = JSON.parse(res.body ?? "[]");
        expect(body.find((m: { chapterId: string }) => m.chapterId === "c1").hasStarted).toBe(true);
        expect(body.find((m: { chapterId: string }) => m.chapterId === "c2").hasStarted).toBe(
          false,
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("is computed per the meeting's own chapter timezone, not the server's UTC date - a meeting 'tomorrow' in UTC can already be past in a zone ahead of it", async () => {
      // 19:00 in Auckland (UTC+13) on 2026-02-11 is 2026-02-11T06:00Z -
      // already passed by "now" below, even though the server's own UTC
      // date (the 10th) is still a full day behind the meeting's stored
      // date (the 11th) - exactly the mismatch an Admin viewing "Past
      // Meetings" from a different timezone can hit.
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-02-11T12:00:00Z"));
      try {
        vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([
          { chapterId: "c1", date: "2026-02-11", time: "19:00" } as never,
        ]);
        vi.mocked(chapters.getChapter).mockResolvedValue(
          chapterFixture({ timezone: "Pacific/Auckland" }),
        );
        vi.mocked(meetings.countRsvps).mockResolvedValue(0);

        const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

        expect(JSON.parse(res.body ?? "[]")[0].hasStarted).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it("is also computed for a not-yet-materialized virtual occurrence, not just a stored meeting", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-02-10T20:00:00Z"));
      try {
        vi.mocked(meetings.listMeetingsInRange).mockResolvedValue([]);
        vi.mocked(chapters.listChapters).mockResolvedValue([
          { id: "c1", status: "active" } as never,
        ]);
        vi.mocked(meetings.listVirtualOccurrencesInRange).mockResolvedValue([
          { chapterId: "c1", date: "2026-02-10", time: "19:00", materialized: false } as never,
        ]);

        const res = await handler(makeEvent({ routeKey: "GET /admin/meetings", claims: asAdmin }));

        expect(JSON.parse(res.body ?? "[]")[0].hasStarted).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe("POST /admin/meetings/cancel", () => {
  const route = "POST /admin/meetings/cancel";

  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        body: { items: [{ chapterId: "c1", date: "2026-02-15" }] },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(meetings.cancelMeeting).not.toHaveBeenCalled();
  });

  it("soft-cancels each upcoming meeting with an audit entry and RSVP notifications, reporting per-item failures instead of failing the batch", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
    try {
      vi.mocked(meetings.cancelMeeting).mockImplementation((chapterId) =>
        chapterId === "c3"
          ? Promise.reject(new Error("This meeting is already canceled"))
          : Promise.resolve({} as never),
      );
      vi.mocked(meetings.listRsvps).mockImplementation((chapterId) =>
        Promise.resolve(
          chapterId === "c1"
            ? [{ chapterId: "c1", date: "2026-02-15", userId: "member2", rsvpAt: "x" }]
            : [],
        ),
      );
      // Needed for the past-meeting check (hasMeetingStarted) ahead of the
      // cancel itself - every item has a real 19:00 start, so whether it's
      // "past" comes down purely to its date vs. now (2026-02-10).
      vi.mocked(meetings.getMeetingOrVirtual).mockImplementation((chapterId, date) =>
        Promise.resolve({ chapterId, date, time: "19:00", materialized: true } as never),
      );
      vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture({ name: "Vancouver" }));

      const res = await handler(
        makeEvent({
          routeKey: route,
          claims: asAdmin,
          body: {
            items: [
              { chapterId: "c1", date: "2026-02-15" },
              { chapterId: "c2", date: "2026-02-01" }, // past
              { chapterId: "c3", date: "2026-02-20" }, // already canceled
            ],
          },
        }),
      );

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body ?? "{}")).toEqual({
        canceled: 1,
        failed: [
          { chapterId: "c2", date: "2026-02-01", reason: "Can't cancel a past meeting" },
          { chapterId: "c3", date: "2026-02-20", reason: "This meeting is already canceled" },
        ],
      });
      expect(meetings.cancelMeeting).not.toHaveBeenCalledWith("c2", "2026-02-01");
      expect(meetings.deleteMeetings).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(
        expect.any(String),
        "meeting.cancel",
        "c1:2026-02-15",
      );
      expect(notifications.createNotification).toHaveBeenCalledTimes(1);
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "member2", type: "meeting_canceled" }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("POST /admin/meetings/delete", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "POST /admin/meetings/delete",
        claims: asMember,
        body: { items: [{ chapterId: "c1", date: "2026-01-01" }] },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(meetings.deleteMeetings).not.toHaveBeenCalled();
  });

  it("deletes the given meetings and records one audit entry", async () => {
    vi.mocked(meetings.deleteMeetings).mockResolvedValue(2);

    const res = await handler(
      makeEvent({
        routeKey: "POST /admin/meetings/delete",
        claims: asAdmin,
        body: {
          items: [
            { chapterId: "c1", date: "2026-01-01" },
            { chapterId: "c2", date: "2026-01-02" },
          ],
        },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ deleted: 2 });
    expect(meetings.deleteMeetings).toHaveBeenCalledWith([
      { chapterId: "c1", date: "2026-01-01" },
      { chapterId: "c2", date: "2026-01-02" },
    ]);
    expect(audit.record).toHaveBeenCalledWith("admin1", "meetings.bulk-delete", "2 meeting(s)");
  });
});

describe("GET /geocode", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "GET /geocode",
        claims: asMember,
        queryStringParameters: { city: "x", country: "y" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(geocode.geocodeCity).not.toHaveBeenCalled();
  });

  it("requires both city and country", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "GET /geocode",
        claims: asAdmin,
        queryStringParameters: { city: "x" },
      }),
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns 404 when nothing matches", async () => {
    vi.mocked(geocode.geocodeCity).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /geocode",
        claims: asAdmin,
        queryStringParameters: { city: "Nowhereville", country: "Nowhere" },
      }),
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns the coordinates for an Admin", async () => {
    vi.mocked(geocode.geocodeCity).mockResolvedValue({ lat: 45.5, lng: -73.6 });

    const res = await handler(
      makeEvent({
        routeKey: "GET /geocode",
        claims: asAdmin,
        queryStringParameters: { city: "Montreal", country: "Canada" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ lat: 45.5, lng: -73.6 });
  });
});

describe("GET /feature-flags", () => {
  it("is readable by a plain Member, no admin check", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, donations: true });

    const res = await handler(makeEvent({ routeKey: "GET /feature-flags", claims: asMember }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ ...ALL_FLAGS_OFF, donations: true });
  });
});

describe("PUT /admin/feature-flags", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/feature-flags",
        claims: asMember,
        body: { key: "donations", enabled: true },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(flags.setFlag).not.toHaveBeenCalled();
  });

  it("rejects an unknown flag key with 400", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/feature-flags",
        claims: asAdmin,
        body: { key: "not-a-real-flag", enabled: true },
      }),
    );

    expect(res.statusCode).toBe(400);
    expect(flags.setFlag).not.toHaveBeenCalled();
  });

  it("toggles the flag and records an audit entry for an Admin", async () => {
    vi.mocked(flags.setFlag).mockResolvedValue({ ...ALL_FLAGS_OFF, donations: true });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/feature-flags",
        claims: asAdmin,
        body: { key: "donations", enabled: true },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(flags.setFlag).toHaveBeenCalledWith("donations", true);
    expect(audit.record).toHaveBeenCalledWith("admin1", "feature-flag.enable", "donations");
  });
});
