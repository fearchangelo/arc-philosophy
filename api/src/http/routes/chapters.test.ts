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
import * as locations from "../../locations/repo.js";
import * as meetings from "../../meetings/repo.js";
import * as tracking from "../../meetings/rsvp-tracking.js";
import * as profile from "../../profile/repo.js";
import * as devices from "../../push/devices-repo.js";
import * as users from "../../admin/users-repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as flags from "../../flags/repo.js";
import * as reports from "../../reports/repo.js";
import * as notifications from "../../notifications/repo.js";
import { handler } from "../handler.js";
import type { Membership } from "../../types.js";
import {
  makeEvent,
  asAdmin,
  asMember,
  ALL_FLAGS_OFF,
  resetRouteMocks,
  membershipFixture,
  chapterFixture,
  noSiblings,
} from "./test-setup.js";

beforeEach(resetRouteMocks);

describe("GET /chapters/photo-upload-url", () => {
  // Only the auth gate is tested here, matching every other photo-upload-
  // url route in this file (media/presign.ts needs real AWS credentials
  // to compute a SigV4 signature, which this test environment doesn't have).
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({ routeKey: "GET /chapters/photo-upload-url", claims: asMember }),
    );
    expect(res.statusCode).toBe(403);
  });
});

describe("GET /chapters/{chapterId}/photo-upload-url", () => {
  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));
    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/photo-upload-url",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );
    expect(res.statusCode).toBe(403);
  });
});

describe("PUT /chapters/{chapterId}", () => {
  it("rejects a plain Member with 403 and never calls updateChapter", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
        body: { name: "x" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(chapters.updateChapter).not.toHaveBeenCalled();
  });

  it("lets the group's Leader edit its details", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(chapters.updateChapter).mockResolvedValue({ id: "c1", name: "New name" } as never);

    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
        body: { name: "New name", description: "We meet weekly." },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(chapters.updateChapter).toHaveBeenCalledWith(
      "c1",
      expect.objectContaining({ name: "New name", description: "We meet weekly." }),
    );
    expect(audit.record).toHaveBeenCalledWith("member1", "chapter.update", "c1");
  });
});

describe("POST /chapters", () => {
  it("rejects a non-Admin with 403 and never calls createChapter", async () => {
    const res = await handler(
      makeEvent({ routeKey: "POST /chapters", claims: asMember, body: { name: "x" } }),
    );
    expect(res.statusCode).toBe(403);
    expect(chapters.createChapter).not.toHaveBeenCalled();
  });

  it("creates the chapter and records an audit entry for an Admin", async () => {
    vi.mocked(chapters.createChapter).mockResolvedValue({
      id: "c1",
      name: "Montreal",
      city: "Montreal",
      country: "Canada",
      language: "en",
      timezone: "America/Toronto",
      logoUrl: null,
      groupPhotoUrl: null,
      lat: 45.5,
      lng: -73.6,
      mode: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
      memberCount: 0,
      status: "active",
      defaultMeetingAddress: null,
      meetingInstructions: null,
      stateProvince: null,
      donationUrl: null,
      description: null,
    });

    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters",
        claims: asAdmin,
        body: {
          name: "Montreal",
          city: "Montreal",
          country: "Canada",
          language: "fr",
          timezone: "America/Toronto",
          lat: 45.5,
          lng: -73.6,
        },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(chapters.createChapter).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledWith("admin1", "chapter.create", "c1");
  });
});

describe("PUT /chapters/{chapterId}/leaders/{userId}", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}/leaders/{userId}",
        claims: asMember,
        pathParameters: { chapterId: "c1", userId: "u2" },
      }),
    );
    expect(res.statusCode).toBe(403);
    expect(membership.setRole).not.toHaveBeenCalled();
  });

  it("appoints the Leader and notifies them, naming the chapter", async () => {
    vi.mocked(membership.setRole).mockResolvedValue({
      chapterId: "c1",
      userId: "u2",
      role: "leader",
    } as Membership);
    vi.mocked(chapters.getChapter).mockResolvedValue({
      name: "Vancouver",
    } as Awaited<ReturnType<typeof chapters.getChapter>>);

    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}/leaders/{userId}",
        claims: asAdmin,
        pathParameters: { chapterId: "c1", userId: "u2" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u2",
        type: "role_elevated",
        title: "You're now a Facilitator of Vancouver",
        link: "/chapters/c1",
      }),
    );
  });
});

describe("GET /chapters/{chapterId}/facilitators", () => {
  it("lists the group's Facilitators to any signed-in user, as First L. with photo only", async () => {
    vi.mocked(membership.listLeaders).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "u9",
        role: "leader",
        userName: "Alex Example",
        profilePictureUrl: "https://media/f.jpg",
      } as never,
    ]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/facilitators",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.getMembership).not.toHaveBeenCalled();
    expect(JSON.parse(res.body ?? "[]")).toEqual([
      { userId: "u9", userName: "Alex E.", profilePictureUrl: "https://media/f.jpg" },
    ]);
  });
});

describe("PUT /chapters/{chapterId}/self-mute", () => {
  const route = "PUT /chapters/{chapterId}/self-mute";
  const pathParameters = { chapterId: "c1" };

  it("returns 404 when the caller hasn't joined the chapter", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { selfMuted: true } }),
    );

    expect(res.statusCode).toBe(404);
    expect(membership.setSelfMuted).not.toHaveBeenCalled();
  });

  it("sets the preference for an existing member", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));

    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { selfMuted: true } }),
    );

    expect(res.statusCode).toBe(204);
    expect(membership.setSelfMuted).toHaveBeenCalledWith("c1", "member1", true);
  });
});

describe("PUT /chapters/{chapterId}/members/{userId}/mute", () => {
  const route = "PUT /chapters/{chapterId}/members/{userId}/mute";
  const pathParameters = { chapterId: "c1", userId: "target1" };

  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { muted: true } }),
    );

    expect(res.statusCode).toBe(403);
    expect(membership.setMutedByLeader).not.toHaveBeenCalled();
  });

  it("allows a Leader to mute a member and records an audit entry", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));

    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { muted: true } }),
    );

    expect(res.statusCode).toBe(204);
    expect(membership.setMutedByLeader).toHaveBeenCalledWith("c1", "target1", true);
    expect(audit.record).toHaveBeenCalledWith("member1", "member.mute", "c1:target1");
  });
});

describe("PUT /chapters/{chapterId}/mode", () => {
  const route = "PUT /chapters/{chapterId}/mode";
  const pathParameters = { chapterId: "c1" };

  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { mode: "announcement-only" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(chapters.setChapterMode).not.toHaveBeenCalled();
  });

  it("allows an Admin regardless of membership", async () => {
    const res = await handler(
      makeEvent({ routeKey: route, claims: asAdmin, pathParameters, body: { mode: "open" } }),
    );

    expect(res.statusCode).toBe(204);
    expect(membership.getMembership).not.toHaveBeenCalled();
    expect(chapters.setChapterMode).toHaveBeenCalledWith("c1", "open");
  });

  it("rejects a mode that isn't open/announcement-only with 400", async () => {
    const res = await handler(
      makeEvent({ routeKey: route, claims: asAdmin, pathParameters, body: { mode: "locked" } }),
    );

    expect(res.statusCode).toBe(400);
    expect(chapters.setChapterMode).not.toHaveBeenCalled();
  });
});

describe("PUT /chapters/{chapterId}/status", () => {
  const route = "PUT /chapters/{chapterId}/status";
  const pathParameters = { chapterId: "c1" };

  it("rejects a Leader with 403 - unlike mode, this is Admin-only", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { status: "inactive" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(chapters.setChapterStatus).not.toHaveBeenCalled();
  });

  it("sets the status and records an audit entry for an Admin", async () => {
    const res = await handler(
      makeEvent({ routeKey: route, claims: asAdmin, pathParameters, body: { status: "inactive" } }),
    );

    expect(res.statusCode).toBe(204);
    expect(chapters.setChapterStatus).toHaveBeenCalledWith("c1", "inactive");
    expect(audit.record).toHaveBeenCalledWith("admin1", "chapter.status.set", "c1:inactive");
  });

  it("rejects a status that isn't active/inactive with 400", async () => {
    const res = await handler(
      makeEvent({ routeKey: route, claims: asAdmin, pathParameters, body: { status: "paused" } }),
    );

    expect(res.statusCode).toBe(400);
    expect(chapters.setChapterStatus).not.toHaveBeenCalled();
  });
});

describe("GET /chapters/{chapterId}/membership", () => {
  it("returns 404 without creating a membership when the caller hasn't joined", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/membership",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(404);
    expect(membership.joinChapter).not.toHaveBeenCalled();
  });

  it("returns the caller's own membership when they've already joined", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/membership",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.getMembership).toHaveBeenCalledWith("c1", "member1");
  });
});

describe("POST /chapters/{chapterId}/membership", () => {
  it("passes the JWT-derived picture (Google federation) through to joinChapter", async () => {
    vi.mocked(membership.joinChapter).mockResolvedValue(membershipFixture({}));

    await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/membership",
        claims: {
          sub: "member1",
          given_name: "Alice",
          picture: "https://lh3.googleusercontent.com/a/abc",
        },
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(membership.joinChapter).toHaveBeenCalledWith(
      "c1",
      "member1",
      "Alice",
      "https://lh3.googleusercontent.com/a/abc",
    );
  });
});

describe("DELETE /chapters/{chapterId}/membership", () => {
  it("leaves the chapter for the calling user", async () => {
    vi.mocked(membership.leaveChapter).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/membership",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(membership.leaveChapter).toHaveBeenCalledWith("c1", "member1");
  });
});

describe("GET /chapters/{chapterId}/members", () => {
  it("rejects a plain member with 403 (Leader/Admin only, like the RSVP list)", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/members",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(membership.listMembers).not.toHaveBeenCalled();
  });

  it("allows a Leader to list the roster", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(membership.listMembers).mockResolvedValue([membershipFixture({})]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/members",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.listMembers).toHaveBeenCalledWith("c1");
  });
});

describe("POST /chapters/{chapterId}/members/{userId}/ban", () => {
  const route = "POST /chapters/{chapterId}/members/{userId}/ban";
  const pathParameters = { chapterId: "c1", userId: "u2" };

  beforeEach(() => {
    vi.mocked(membership.listMemberships).mockResolvedValue([]);
    vi.mocked(devices.listDevices).mockResolvedValue([]);
    vi.mocked(meetings.listMeetingSiblingsInRange).mockResolvedValue(noSiblings());
  });

  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(403);
    expect(membership.banMember).not.toHaveBeenCalled();
    expect(profile.suspend).not.toHaveBeenCalled();
  });

  it("removes the member from the group and suspends their account, for a Leader", async () => {
    vi.mocked(membership.getMembership)
      .mockResolvedValueOnce(membershipFixture({ role: "leader" })) // requireLeaderOrAdmin
      .mockResolvedValueOnce({ ...membershipFixture({ role: "member" }), userName: "Bob" }); // target lookup
    vi.mocked(devices.listDevices).mockResolvedValue([
      { userId: "u2", platform: "ios", token: "tok", updatedAt: "2026-01-01T00:00:00.000Z" },
    ]);

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { reason: "Harassment" },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(membership.banMember).toHaveBeenCalledWith("c1", "u2", "Bob", "member1", "Harassment");
    expect(profile.suspend).toHaveBeenCalledWith("u2", { by: "member1", chapterId: "c1" });
    expect(devices.removeDevice).toHaveBeenCalledWith("u2", "tok");
    expect(audit.record).toHaveBeenCalledWith("member1", "member.ban", "c1:u2");
  });

  it("takes them off the upcoming meetings of every group they're in", async () => {
    vi.mocked(membership.getMembership)
      .mockResolvedValueOnce(membershipFixture({ role: "leader" }))
      .mockResolvedValueOnce(membershipFixture({ userId: "u2" }));
    vi.mocked(membership.listMemberships).mockResolvedValue([
      membershipFixture({ userId: "u2", chapterId: "c1" }),
      membershipFixture({ userId: "u2", chapterId: "c2" }),
    ]);
    vi.mocked(chapters.getChapter).mockImplementation(async (id) => chapterFixture({ id }));
    vi.mocked(meetings.listMeetingSiblingsInRange).mockImplementation(async (chapterId) => ({
      ...noSiblings(),
      rsvps:
        chapterId === "c2"
          ? [{ chapterId: "c2", date: "2999-01-08", userId: "u2", rsvpAt: "2026-01-01T00:00:00Z" }]
          : [],
    }));
    vi.mocked(meetings.getRsvp).mockResolvedValue({
      chapterId: "c2",
      date: "2999-01-08",
      userId: "u2",
      rsvpAt: "2026-01-01T00:00:00Z",
    });

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(204);
    expect(meetings.listMeetingSiblingsInRange).toHaveBeenCalledTimes(2);
    expect(meetings.cancelRsvp).toHaveBeenCalledWith("c2", "2999-01-08", "u2");
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ chapterId: "c2", userId: "u2", action: "removed", by: "member1" }),
    );
  });

  it("doesn't let anyone suspend themselves", async () => {
    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asAdmin,
        pathParameters: { chapterId: "c1", userId: "admin1" },
      }),
    );

    expect(res.statusCode).toBe(400);
    expect(profile.suspend).not.toHaveBeenCalled();
  });

  it("doesn't let a Facilitator suspend a co-Facilitator", async () => {
    vi.mocked(membership.getMembership)
      .mockResolvedValueOnce(membershipFixture({ role: "leader" }))
      .mockResolvedValueOnce(membershipFixture({ userId: "u2", role: "leader" }));

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(403);
    expect(membership.banMember).not.toHaveBeenCalled();
    expect(profile.suspend).not.toHaveBeenCalled();
  });

  it("lets an Admin suspend a Facilitator", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(
      membershipFixture({ userId: "u2", role: "leader" }),
    );

    const res = await handler(makeEvent({ routeKey: route, claims: asAdmin, pathParameters }));

    expect(res.statusCode).toBe(204);
    expect(profile.suspend).toHaveBeenCalledWith("u2", { by: "admin1", chapterId: "c1" });
  });

  it("refuses to suspend an Admin", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ userId: "u2" }));
    vi.mocked(users.getUserSummary).mockResolvedValue({
      isAdmin: true,
    } as Awaited<ReturnType<typeof users.getUserSummary>>);

    const res = await handler(makeEvent({ routeKey: route, claims: asAdmin, pathParameters }));

    expect(res.statusCode).toBe(403);
    expect(profile.suspend).not.toHaveBeenCalled();
  });
});

describe("DELETE /chapters/{chapterId}/members/{userId}/ban", () => {
  it("rejects a Leader - lifting a suspension is Admin-only", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/members/{userId}/ban",
        claims: asMember,
        pathParameters: { chapterId: "c1", userId: "u2" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(membership.unbanMember).not.toHaveBeenCalled();
    expect(profile.liftSuspension).not.toHaveBeenCalled();
  });

  it("unbans and lifts the suspension for an Admin", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/members/{userId}/ban",
        claims: asAdmin,
        pathParameters: { chapterId: "c1", userId: "u2" },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(membership.unbanMember).toHaveBeenCalledWith("c1", "u2");
    expect(profile.liftSuspension).toHaveBeenCalledWith("u2");
    expect(audit.record).toHaveBeenCalledWith("admin1", "member.unban", "c1:u2");
  });
});

describe("POST /chapters/{chapterId}/reports", () => {
  const route = "POST /chapters/{chapterId}/reports";
  const pathParameters = { chapterId: "c1" };

  it("returns 404 when the reporting flag is off", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { reportedUserId: "u2", reason: "x" },
      }),
    );

    expect(res.statusCode).toBe(404);
  });

  it("rejects a non-member with 403", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, reporting: true });
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { reportedUserId: "u2", reason: "x" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(reports.createReport).not.toHaveBeenCalled();
  });

  it("creates a report attributed to the caller, naming the reported member", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, reporting: true });
    vi.mocked(membership.getMembership)
      .mockResolvedValueOnce(membershipFixture({})) // requireMember (the reporter)
      .mockResolvedValueOnce({ ...membershipFixture({}), userName: "Bob" }); // reported user lookup

    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { reportedUserId: "u2", reason: "Harassment in chat" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(reports.createReport).toHaveBeenCalledWith({
      chapterId: "c1",
      reportedUserId: "u2",
      reportedUserName: "Bob",
      reportedBy: "member1",
      reportedByName: "Member",
      reason: "Harassment in chat",
    });
  });
});

describe("GET /chapters/{chapterId}/reports", () => {
  it("rejects a plain Member with 403", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, reporting: true });
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/reports",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(403);
  });

  it("lists reports for a Leader", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, reporting: true });
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(reports.listReports).mockResolvedValue([]);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/reports",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(reports.listReports).toHaveBeenCalledWith("c1");
  });
});

describe("PUT /chapters/{chapterId}/reports/{id}/resolve", () => {
  it("resolves the report for a Leader and records an audit entry", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, reporting: true });
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(reports.resolveReport).mockResolvedValue({
      id: "r1",
      chapterId: "c1",
      reportedUserId: "u2",
      reportedUserName: "Bob",
      reportedBy: "member1",
      reportedByName: "Member",
      reason: "x",
      status: "resolved",
      createdAt: "2026-01-01T00:00:00.000Z",
      resolvedAt: "2026-01-02T00:00:00.000Z",
      resolvedBy: "leader1",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}/reports/{id}/resolve",
        claims: asMember,
        pathParameters: { chapterId: "c1", id: "r1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(reports.resolveReport).toHaveBeenCalledWith("c1", "r1", "member1");
    expect(audit.record).toHaveBeenCalledWith("member1", "report.resolve", "c1:r1");
  });
});

describe("saved locations", () => {
  it("are Facilitator-only and audited", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    const denied = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/locations",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );
    expect(denied.statusCode).toBe(403);

    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(locations.createLocation).mockResolvedValue({
      id: "l1",
      name: "The Library",
    } as never);
    const created = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/locations",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
        body: { name: "The Library", address: "12 Bloomsbury Sq" },
      }),
    );
    expect(created.statusCode).toBe(201);
    expect(locations.createLocation).toHaveBeenCalledWith("c1", {
      name: "The Library",
      address: "12 Bloomsbury Sq",
    });
    expect(audit.record).toHaveBeenCalledWith("member1", "location.create", "c1:The Library");
  });

  it("maps a missing name to 400", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(locations.updateLocation).mockRejectedValue(new Error("A location needs a name"));
    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}/locations/{locationId}",
        claims: asMember,
        pathParameters: { chapterId: "c1", locationId: "l1" },
        body: { name: "", address: "x" },
      }),
    );
    expect(res.statusCode).toBe(400);
  });
});
