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
import * as chat from "../../chat/repo.js";
import * as meetings from "../../meetings/repo.js";
import * as personalData from "../../privacy/personal-data.js";
import * as profile from "../../profile/repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as notifications from "../../notifications/repo.js";
import * as devices from "../../push/devices-repo.js";
import { handler } from "../handler.js";
import {
  makeEvent,
  asAdmin,
  asMember,
  resetRouteMocks,
  membershipFixture,
  noSiblings,
} from "./test-setup.js";

beforeEach(resetRouteMocks);

describe("/me/devices", () => {
  it("registers this phone's push token for the caller", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "POST /me/devices",
        claims: asMember,
        body: { platform: "ios", token: "abc123" },
      }),
    );
    expect(res.statusCode).toBe(204);
    expect(devices.registerDevice).toHaveBeenCalledWith("member1", "ios", "abc123");
  });

  it("rejects an unknown platform or a missing token with 400", async () => {
    const bad = await handler(
      makeEvent({
        routeKey: "POST /me/devices",
        claims: asMember,
        body: { platform: "web", token: "x" },
      }),
    );
    const empty = await handler(
      makeEvent({ routeKey: "POST /me/devices", claims: asMember, body: { platform: "android" } }),
    );
    expect(bad.statusCode).toBe(400);
    expect(empty.statusCode).toBe(400);
    expect(devices.registerDevice).not.toHaveBeenCalled();
  });

  it("forgets this phone on sign-out", async () => {
    const res = await handler(
      makeEvent({ routeKey: "DELETE /me/devices", claims: asMember, body: { token: "abc123" } }),
    );
    expect(res.statusCode).toBe(204);
    expect(devices.removeDevice).toHaveBeenCalledWith("member1", "abc123");
  });
});

describe("GET /me/memberships", () => {
  it("returns the chapter ids this user has joined, any role", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "member",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);

    const res = await handler(makeEvent({ routeKey: "GET /me/memberships", claims: asMember }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toEqual(["c1"]);
    expect(membership.listMemberships).toHaveBeenCalledWith("member1");
  });
});

describe("POST /me/onboarding-complete", () => {
  it("records that the caller has seen Get Started completed", async () => {
    const res = await handler(
      makeEvent({ routeKey: "POST /me/onboarding-complete", claims: asMember }),
    );

    expect(res.statusCode).toBe(204);
    expect(profile.markOnboardingCompleted).toHaveBeenCalledWith("member1");
  });
});

describe("GET /me/profile", () => {
  it("falls back to the JWT-derived name/email when no profile has been saved", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /me/profile",
        claims: { sub: "u1", given_name: "Alex", email: "alex@x.com" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({
      userId: "u1",
      firstName: "Alex",
      lastName: "",
      displayName: "Alex",
      email: "alex@x.com",
      phone: null,
      profilePictureUrl: null,
      hasCustomDisplayName: false,
      onboardingDone: false,
      introSeen: false,
      language: null,
      suspended: false,
    });
  });

  it("never falls back to a phone/OTP account's synthetic placeholder email", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /me/profile",
        claims: { sub: "u1", phone_number: "+15551234567", email: "abc-123@phone.invalid" },
      }),
    );

    expect(JSON.parse(res.body ?? "{}")).toMatchObject({ email: "", phone: "+15551234567" });
  });

  it("falls back to the JWT-derived picture (Google federation) when no profile has been saved", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /me/profile",
        claims: {
          sub: "u1",
          given_name: "Alex",
          picture: "https://lh3.googleusercontent.com/a/abc",
        },
      }),
    );

    expect(JSON.parse(res.body ?? "{}")).toMatchObject({
      profilePictureUrl: "https://lh3.googleusercontent.com/a/abc",
    });
  });

  it("prefers a saved name/email and picture over the JWT-derived ones", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue({
      userId: "u1",
      firstName: "Phil",
      lastName: "O'Sopher",
      displayName: "Phil O'Sopher",
      email: "phil@x.com",
      profilePictureUrl: "https://x/a.jpg",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /me/profile",
        claims: { sub: "u1", given_name: "Alex", email: "alex@x.com" },
      }),
    );

    expect(JSON.parse(res.body ?? "{}")).toEqual({
      userId: "u1",
      firstName: "Phil",
      lastName: "O'Sopher",
      displayName: "Phil O'Sopher",
      email: "phil@x.com",
      phone: null,
      profilePictureUrl: "https://x/a.jpg",
      hasCustomDisplayName: true,
      onboardingDone: false,
      introSeen: false,
      language: null,
      suspended: false,
    });
  });
});

describe("PUT /me/profile", () => {
  it("saves the given fields for this user", async () => {
    vi.mocked(profile.setProfile).mockResolvedValue({ userId: "u1", displayName: "Phil Sopher" });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /me/profile",
        claims: { sub: "u1" },
        body: { firstName: "Phil", lastName: "Sopher", email: "phil@x.com" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(profile.setProfile).toHaveBeenCalledWith("u1", {
      firstName: "Phil",
      lastName: "Sopher",
      email: "phil@x.com",
      profilePictureUrl: undefined,
    });
  });

  it("syncs displayName/profilePictureUrl (never email) onto every one of this user's existing memberships", async () => {
    vi.mocked(profile.setProfile).mockResolvedValue({
      userId: "u1",
      displayName: "Phil Sopher",
      email: "phil@x.com",
    });

    await handler(
      makeEvent({
        routeKey: "PUT /me/profile",
        claims: { sub: "u1" },
        body: {
          firstName: "Phil",
          lastName: "Sopher",
          email: "phil@x.com",
          profilePictureUrl: "https://x/a.jpg",
        },
      }),
    );

    expect(membership.syncProfileToMemberships).toHaveBeenCalledWith("u1", {
      userName: "Phil Sopher",
      profilePictureUrl: "https://x/a.jpg",
    });
  });
});

describe("the app language on the profile", () => {
  it("returns the saved language", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue({ userId: "u1", language: "pt" });

    const res = await handler(makeEvent({ routeKey: "GET /me/profile", claims: { sub: "u1" } }));

    expect(JSON.parse(res.body ?? "{}")).toMatchObject({ language: "pt" });
  });

  it("saves a supported language without rewriting the user's memberships", async () => {
    vi.mocked(profile.setProfile).mockResolvedValue({ userId: "u1", language: "ja" });

    const res = await handler(
      makeEvent({ routeKey: "PUT /me/profile", claims: { sub: "u1" }, body: { language: "ja" } }),
    );

    expect(res.statusCode).toBe(200);
    expect(profile.setProfile).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ language: "ja" }),
    );
    expect(membership.syncProfileToMemberships).not.toHaveBeenCalled();
  });

  it("rejects a language the app doesn't offer", async () => {
    const res = await handler(
      makeEvent({ routeKey: "PUT /me/profile", claims: { sub: "u1" }, body: { language: "xx" } }),
    );

    expect(res.statusCode).toBe(400);
    expect(profile.setProfile).not.toHaveBeenCalled();
  });
});

describe("a saved profile name is used everywhere a display name is shown", () => {
  it("uses the saved display name for a posted chat message, not the JWT-derived one", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue({
      userId: "member1",
      displayName: "Phil O'Sopher",
    });
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));

    await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/messages",
        claims: { sub: "member1", given_name: "Ignored" },
        pathParameters: { chapterId: "c1" },
        body: { text: "hi" },
      }),
    );

    expect(chat.postMessage).toHaveBeenCalledWith(
      "c1",
      "member1",
      "Phil O'Sopher",
      null,
      "member",
      "hi",
    );
  });
});

describe("GET /me/pending-reports", () => {
  it("lists pending reports across the caller's active led chapters, most recent first", async () => {
    vi.mocked(membership.listLeaderships).mockResolvedValue([
      { chapterId: "c1" } as never,
      { chapterId: "c2" } as never,
    ]);
    vi.mocked(chapters.getChapter).mockImplementation((id) =>
      Promise.resolve(
        (id === "c1"
          ? { id: "c1", name: "Vancouver", country: "Canada", status: "active" }
          : { id: "c2", name: "Old", country: "Canada", status: "inactive" }) as never,
      ),
    );
    vi.mocked(meetings.listPendingReports).mockImplementation((id) =>
      Promise.resolve(
        id === "c1"
          ? ([
              { date: "2026-01-08", time: "19:00", materialized: false },
              {
                date: "2026-01-12",
                time: "18:30",
                materialized: true,
                attendanceCount: 4,
                photoUrl: null,
              },
            ] as never)
          : ([{ date: "2026-01-10", time: "19:00", materialized: false }] as never),
      ),
    );

    vi.mocked(meetings.countRsvps).mockResolvedValue(3);

    const res = await handler(makeEvent({ routeKey: "GET /me/pending-reports", claims: asMember }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toEqual([
      {
        chapterId: "c1",
        chapterName: "Vancouver",
        country: "Canada",
        date: "2026-01-12",
        time: "18:30",
        rsvpCount: 3,
        attendanceCount: 4,
        photoUrl: null,
        attendanceReported: true,
        photoUploaded: false,
      },
      {
        chapterId: "c1",
        chapterName: "Vancouver",
        country: "Canada",
        date: "2026-01-08",
        time: "19:00",
        rsvpCount: 3,
        attendanceCount: null,
        photoUrl: null,
        attendanceReported: false,
        photoUploaded: false,
      },
    ]);
  });
});

describe("GET /me/pending-reviews", () => {
  it("lists recent RSVP'd meetings not yet reviewed or dismissed, skipping led chapters", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-20T12:00:00Z"));
    try {
      vi.mocked(membership.listMemberships).mockResolvedValue([
        { chapterId: "c1", role: "member" } as never,
        { chapterId: "c2", role: "leader" } as never,
      ]);
      vi.mocked(chapters.getChapter).mockResolvedValue({
        id: "c1",
        name: "Vancouver",
        country: "Canada",
        timezone: "America/Vancouver",
        status: "active",
      } as never);
      vi.mocked(meetings.listPastMeetings).mockResolvedValue([
        { date: "2026-01-15", time: "19:00", photoUrl: "https://x/p.jpg" },
        { date: "2026-01-14", time: "19:00", photoUrl: null },
        { date: "2026-01-13", time: "19:00", photoUrl: null },
        { date: "2026-01-12", time: "19:00", photoUrl: null },
        { date: "2025-12-01", time: "19:00", photoUrl: null },
      ] as never);
      // One range query per group answers "RSVP'd? reviewed? dismissed?"
      // for every meeting in the window.
      vi.mocked(meetings.listMeetingSiblingsInRange).mockResolvedValue({
        ...noSiblings(),
        rsvps: ["2026-01-15", "2026-01-14", "2026-01-13"].map((date) => ({
          chapterId: "c1",
          date,
          userId: "member1",
          rsvpAt: "x",
        })),
        reviews: [{ chapterId: "c1", date: "2026-01-14", userId: "member1", rating: 5 } as never],
        dismissedReviews: [{ date: "2026-01-13", userId: "member1" }],
      });

      const res = await handler(
        makeEvent({ routeKey: "GET /me/pending-reviews", claims: asMember }),
      );

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body ?? "[]")).toEqual([
        {
          chapterId: "c1",
          chapterName: "Vancouver",
          country: "Canada",
          date: "2026-01-15",
          time: "19:00",
          photoUrl: "https://x/p.jpg",
          donationUrl: null,
        },
      ]);
      expect(chapters.getChapter).toHaveBeenCalledTimes(1);
      expect(meetings.listMeetingSiblingsInRange).toHaveBeenCalledWith(
        "c1",
        "2026-01-12",
        "2026-01-15",
      );
      expect(meetings.getRsvp).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GET /me/leaderships", () => {
  it("returns the chapter ids this user leads", async () => {
    vi.mocked(membership.listLeaderships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
      {
        chapterId: "c2",
        userId: "member1",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);

    const res = await handler(makeEvent({ routeKey: "GET /me/leaderships", claims: asMember }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toEqual(["c1", "c2"]);
    expect(membership.listLeaderships).toHaveBeenCalledWith("member1");
  });
});

describe("GET /me/notifications", () => {
  it("returns the caller's own inbox", async () => {
    vi.mocked(notifications.listNotifications).mockResolvedValue([
      {
        id: "n1",
        userId: "member1",
        type: "role_elevated",
        title: "You're now a Facilitator of Vancouver",
        body: null,
        link: "/chapters/c1",
        read: false,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);

    const res = await handler(makeEvent({ routeKey: "GET /me/notifications", claims: asMember }));

    expect(res.statusCode).toBe(200);
    expect(notifications.listNotifications).toHaveBeenCalledWith("member1");
    expect(JSON.parse(res.body ?? "[]")).toHaveLength(1);
  });
});

describe("PUT /me/notifications/{id}/read", () => {
  it("marks the caller's own notification read", async () => {
    vi.mocked(notifications.markRead).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "PUT /me/notifications/{id}/read",
        claims: asMember,
        pathParameters: { id: "n1" },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(notifications.markRead).toHaveBeenCalledWith("member1", "n1");
  });

  it("returns 404 when the notification doesn't exist", async () => {
    vi.mocked(notifications.markRead).mockRejectedValue(new Error("not found"));

    const res = await handler(
      makeEvent({
        routeKey: "PUT /me/notifications/{id}/read",
        claims: asMember,
        pathParameters: { id: "missing" },
      }),
    );

    expect(res.statusCode).toBe(404);
  });
});

describe("DELETE /me/notifications/{id}", () => {
  it("deletes the caller's own notification", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /me/notifications/{id}",
        claims: asMember,
        pathParameters: { id: "n1" },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(notifications.deleteNotification).toHaveBeenCalledWith("member1", "n1");
  });
});

describe("personal data (GDPR access and erasure)", () => {
  it("lets anyone download their own data", async () => {
    vi.mocked(personalData.exportPersonalData).mockResolvedValue({ account: { id: "member1" } });
    const res = await handler(makeEvent({ routeKey: "GET /me/data-export", claims: asMember }));
    expect(res.statusCode).toBe(200);
    expect(personalData.exportPersonalData).toHaveBeenCalledWith("member1");
  });

  it("deletes the caller's own account, without naming them in the audit log", async () => {
    vi.mocked(personalData.deletePersonalData).mockResolvedValue({
      deleted: 3,
      anonymized: 1,
      groupsLeft: 1,
    });
    const res = await handler(makeEvent({ routeKey: "DELETE /me/account", claims: asMember }));
    expect(res.statusCode).toBe(200);
    expect(personalData.deletePersonalData).toHaveBeenCalledWith("member1");
    expect(audit.record).toHaveBeenCalledWith("deleted-user", "user.self-delete", "account");
  });

  it("keeps exporting/deleting someone else Admin-only", async () => {
    for (const routeKey of ["GET /admin/users/{sub}/data-export", "DELETE /admin/users/{sub}"]) {
      const res = await handler(
        makeEvent({ routeKey, claims: asMember, pathParameters: { sub: "other" } }),
      );
      expect(res.statusCode).toBe(403);
    }
    expect(personalData.deletePersonalData).not.toHaveBeenCalled();
  });

  it("lets an Admin export and delete a member, but not themselves from there", async () => {
    vi.mocked(personalData.deletePersonalData).mockResolvedValue({
      deleted: 1,
      anonymized: 0,
      groupsLeft: 0,
    });
    const exported = await handler(
      makeEvent({
        routeKey: "GET /admin/users/{sub}/data-export",
        claims: asAdmin,
        pathParameters: { sub: "other" },
      }),
    );
    expect(exported.statusCode).toBe(200);
    expect(audit.record).toHaveBeenCalledWith("admin1", "user.data-export", "other");

    const self = await handler(
      makeEvent({
        routeKey: "DELETE /admin/users/{sub}",
        claims: asAdmin,
        pathParameters: { sub: "admin1" },
      }),
    );
    expect(self.statusCode).toBe(400);

    const res = await handler(
      makeEvent({
        routeKey: "DELETE /admin/users/{sub}",
        claims: asAdmin,
        pathParameters: { sub: "other" },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(personalData.deletePersonalData).toHaveBeenCalledWith("other");
    expect(personalData.deletePersonalData).toHaveBeenCalledTimes(1);
  });
});
