import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";

vi.mock("../chapters/repo.js");
vi.mock("../chapters/membership-repo.js");
vi.mock("../chat/repo.js");
vi.mock("../meetings/repo.js");
vi.mock("../meetings/nearby.js");
vi.mock("../meetings/reviews-repo.js");
vi.mock("../meetings/rsvp-tracking.js");
vi.mock("../locations/repo.js");
vi.mock("../privacy/personal-data.js");
vi.mock("../profile/repo.js");
vi.mock("../admin/audit-repo.js");
vi.mock("../admin/users-repo.js");
vi.mock("../topics/repo.js");
vi.mock("../topic-catalog/repo.js");
vi.mock("../geocode/geocode.js");
vi.mock("../flags/repo.js");
vi.mock("../topic-suggestions/repo.js");
vi.mock("../reports/repo.js");
vi.mock("../notifications/repo.js");
vi.mock("../push/devices-repo.js");
vi.mock("../auth/rate-limit.js");

import * as chapters from "../chapters/repo.js";
import * as membership from "../chapters/membership-repo.js";
import * as chat from "../chat/repo.js";
import * as meetings from "../meetings/repo.js";
import * as nearbyMeetings from "../meetings/nearby.js";
import * as reviews from "../meetings/reviews-repo.js";
import * as tracking from "../meetings/rsvp-tracking.js";
import * as locations from "../locations/repo.js";
import * as personalData from "../privacy/personal-data.js";
import * as profile from "../profile/repo.js";
import * as audit from "../admin/audit-repo.js";
import * as users from "../admin/users-repo.js";
import * as topics from "../topics/repo.js";
import * as topicCatalog from "../topic-catalog/repo.js";
import * as geocode from "../geocode/geocode.js";
import * as flags from "../flags/repo.js";
import * as topicSuggestions from "../topic-suggestions/repo.js";
import * as reports from "../reports/repo.js";
import * as notifications from "../notifications/repo.js";
import * as devices from "../push/devices-repo.js";
import { checkRateLimit } from "../auth/rate-limit.js";
import { handler } from "./handler.js";
import { DEFAULT_RSVP_SETTINGS } from "../meetings/rsvp-settings.js";
import type { Chapter, FeatureFlags, Membership } from "../types.js";

function makeEvent(opts: {
  routeKey: string;
  claims?: Record<string, unknown>;
  pathParameters?: Record<string, string>;
  queryStringParameters?: Record<string, string>;
  body?: unknown;
}): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey: opts.routeKey,
    pathParameters: opts.pathParameters,
    queryStringParameters: opts.queryStringParameters,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    requestContext: {
      authorizer: { jwt: { claims: opts.claims ?? { sub: "u1" }, scopes: null } },
      http: { sourceIp: "203.0.113.1" },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

// What every meeting gets when nobody's turned on spots/waitlist/check-in.
const DEFAULT_RSVP_STATE = {
  rsvpSettings: DEFAULT_RSVP_SETTINGS,
  spotsLeft: null,
  waitlistCount: 0,
  waitlistPosition: null,
  rsvpsClosed: false,
};

const asAdmin = { sub: "admin1", "cognito:groups": ["Admins"] };
const asMember = { sub: "member1" };

const ALL_FLAGS_OFF: FeatureFlags = {
  donations: false,
  topicSuggestions: false,
  meetingInstructions: false,
  banishment: false,
  reporting: false,
};

beforeEach(() => {
  // resetAllMocks (not clearAllMocks) so a mockResolvedValue/mockRejectedValue
  // set in one test can't leak its implementation into the next.
  vi.resetAllMocks();
  // Every backlog feature (docs/BACKLOG.md) defaults to off - tests for a
  // specific flag-gated route override this with their own
  // mockResolvedValue, everything else just needs a real object back so
  // requireFeature/flag reads don't blow up on `undefined`.
  vi.mocked(flags.getFlags).mockResolvedValue(ALL_FLAGS_OFF);
  vi.mocked(notifications.createNotification).mockResolvedValue(null);
  // Only exercised by an anonymous request (empty claims) - see the
  // public-route tests below that override this to prove the 429 path.
  vi.mocked(checkRateLimit).mockResolvedValue(true);
});

describe("request body parsing", () => {
  it("answers a body that isn't JSON with 400, not 500", async () => {
    const event = makeEvent({ routeKey: "PUT /chapters/{chapterId}/mode", claims: asAdmin });
    event.pathParameters = { chapterId: "c1" };
    event.body = "{not json";

    const res = await handler(event);

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body ?? "{}").error).toMatch(/valid JSON/);
    expect(chapters.setChapterMode).not.toHaveBeenCalled();
  });

  it("answers a JSON body that isn't an object with 400", async () => {
    const event = makeEvent({ routeKey: "PUT /chapters/{chapterId}/mode", claims: asAdmin });
    event.pathParameters = { chapterId: "c1" };
    event.body = "[1, 2]";

    const res = await handler(event);

    expect(res.statusCode).toBe(400);
    expect(chapters.setChapterMode).not.toHaveBeenCalled();
  });
});

describe("anonymous-caller rate limiting", () => {
  it("checks the per-IP limit for a request with no claims at all, keyed by source IP", async () => {
    vi.mocked(chapters.listChapters).mockResolvedValue([]);

    const res = await handler(makeEvent({ routeKey: "GET /chapters", claims: {} }));

    expect(res.statusCode).toBe(200);
    expect(checkRateLimit).toHaveBeenCalledWith("public-browse:203.0.113.1", expect.any(Number));
  });

  it("returns 429 once the per-IP limit is hit, without running the route at all", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue(false);

    const res = await handler(makeEvent({ routeKey: "GET /chapters", claims: {} }));

    expect(res.statusCode).toBe(429);
    expect(chapters.listChapters).not.toHaveBeenCalled();
  });

  it("never looks up a profile for an anonymous caller", async () => {
    vi.mocked(chapters.listChapters).mockResolvedValue([]);

    await handler(makeEvent({ routeKey: "GET /chapters", claims: {} }));

    expect(profile.getProfile).not.toHaveBeenCalled();
    expect(profile.markFirstSeen).not.toHaveBeenCalled();
  });

  it("never checks the rate limit for an authenticated caller", async () => {
    vi.mocked(chapters.listChapters).mockResolvedValue([]);

    const res = await handler(makeEvent({ routeKey: "GET /chapters", claims: asMember }));

    expect(res.statusCode).toBe(200);
    expect(checkRateLimit).not.toHaveBeenCalled();
  });
});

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
        body: { name: "Montreal", city: "Montreal", country: "Canada", lat: 45.5, lng: -73.6 },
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

describe("GET /admin/audit-log", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(makeEvent({ routeKey: "GET /admin/audit-log", claims: asMember }));
    expect(res.statusCode).toBe(403);
    expect(audit.list).not.toHaveBeenCalled();
  });
});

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

describe("DELETE /chapters/{chapterId}/messages/{messageId}", () => {
  const route = "DELETE /chapters/{chapterId}/messages/{messageId}";
  const pathParameters = { chapterId: "c1", messageId: "m1" };
  const someoneElses = {
    chapterId: "c1",
    id: "m1",
    senderId: "other",
    senderName: "Other",
    senderProfilePictureUrl: null,
    senderRole: "member" as const,
    text: "hi",
    sentAt: "x",
  };

  it("lets a Facilitator delete someone else's message, and audits it", async () => {
    vi.mocked(chat.getMessage).mockResolvedValue(someoneElses);
    vi.mocked(membership.getMembership).mockResolvedValue({ role: "leader" } as Membership);
    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));
    expect(res.statusCode).toBe(204);
    expect(chat.deleteMessage).toHaveBeenCalledWith("c1", "m1", "member1", false);
    expect(audit.record).toHaveBeenCalledWith("member1", "message.delete", "c1:m1");
  });

  it("lets anyone delete their own message, as an author delete", async () => {
    vi.mocked(chat.getMessage).mockResolvedValue({ ...someoneElses, senderId: "member1" });
    vi.mocked(membership.getMembership).mockResolvedValue({ role: "member" } as Membership);
    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));
    expect(res.statusCode).toBe(204);
    expect(chat.deleteMessage).toHaveBeenCalledWith("c1", "m1", "member1", true);
  });

  it("rejects a plain Member deleting someone else's with 403", async () => {
    vi.mocked(chat.getMessage).mockResolvedValue(someoneElses);
    vi.mocked(membership.getMembership).mockResolvedValue({ role: "member" } as Membership);
    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));
    expect(res.statusCode).toBe(403);
    expect(chat.deleteMessage).not.toHaveBeenCalled();
  });
});

describe("GET /chapters/{chapterId}/messages", () => {
  const route = "GET /chapters/{chapterId}/messages";
  const base = {
    chapterId: "c1",
    senderProfilePictureUrl: null,
    senderRole: "member" as const,
    sentAt: "x",
  };

  beforeEach(async () => {
    const actual = await vi.importActual<typeof chat>("../chat/repo.js");
    vi.mocked(chat.redactDeleted).mockImplementation(actual.redactDeleted);
    vi.mocked(membership.getMembership).mockResolvedValue({ role: "member" } as Membership);
    vi.mocked(chat.listMessagesSince).mockResolvedValue({
      messages: [
        { ...base, id: "m2", senderId: "u9", senderName: "Rude", text: "bad", deletedAt: "y" },
        {
          ...base,
          id: "m3",
          senderId: "u8",
          senderName: "Gone",
          text: "regret",
          deletedAt: "y",
          deletedByAuthor: true,
        },
      ],
      nextCursor: "m3",
    });
    vi.mocked(chat.listRecentChanges).mockResolvedValue([
      { ...base, id: "m1", senderId: "u7", senderName: "Ed", text: "fixed", editedAt: "z" },
    ]);
  });

  it("never sends a deleted message's text or author, and drops author-deleted ones", async () => {
    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters: { chapterId: "c1" } }),
    );
    const body = JSON.parse(res.body ?? "{}");
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0]).toMatchObject({ id: "m2", text: "", senderName: "", deleted: true });
    expect(res.body).not.toContain("Rude");
    expect(res.body).not.toContain("regret");
    expect(body.changed).toEqual([]);
  });

  it("returns recent edits and deletions on a poll", async () => {
    const res = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters: { chapterId: "c1" },
        queryStringParameters: { since: "m1" },
      }),
    );
    const body = JSON.parse(res.body ?? "{}");
    expect(body.changed).toEqual([expect.objectContaining({ id: "m1", text: "fixed" })]);
    expect(body.deletedIds).toEqual([]);
  });
});

describe("PUT /chapters/{chapterId}/messages/{messageId}", () => {
  it("edits the caller's own message without leaking its history", async () => {
    const actual = await vi.importActual<typeof chat>("../chat/repo.js");
    vi.mocked(chat.redactDeleted).mockImplementation(actual.redactDeleted);
    vi.mocked(membership.getMembership).mockResolvedValue({ role: "member" } as Membership);
    vi.mocked(chat.editMessage).mockResolvedValue({
      chapterId: "c1",
      id: "m1",
      senderId: "member1",
      senderName: "Me",
      senderProfilePictureUrl: null,
      senderRole: "member",
      text: "fixed",
      sentAt: "x",
      editedAt: "y",
      editHistory: ["typo"],
    });
    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}/messages/{messageId}",
        claims: asMember,
        pathParameters: { chapterId: "c1", messageId: "m1" },
        body: { text: "fixed" },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(chat.editMessage).toHaveBeenCalledWith("c1", "m1", "member1", "fixed");
    expect(res.body).not.toContain("typo");
  });
});

describe("POST /chapters/{chapterId}/messages", () => {
  const route = "POST /chapters/{chapterId}/messages";
  const pathParameters = { chapterId: "c1" };

  it("rejects a muted member with 403 and never posts the message", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue({
      chapterId: "c1",
      userId: "member1",
      role: "member",
      mutedByLeader: true,
      selfMuted: false,
      joinedAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { text: "hi" } }),
    );

    expect(res.statusCode).toBe(403);
    expect(chat.postMessage).not.toHaveBeenCalled();
  });

  it("rejects a Member (not a Leader) in an announcement-only chapter", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue({
      chapterId: "c1",
      userId: "member1",
      role: "member",
      mutedByLeader: false,
      selfMuted: false,
      joinedAt: "2026-01-01T00:00:00.000Z",
    });
    vi.mocked(chapters.getChapter).mockResolvedValue({
      id: "c1",
      name: "x",
      city: "x",
      country: "x",
      language: "en",
      timezone: "UTC",
      logoUrl: null,
      groupPhotoUrl: null,
      lat: 0,
      lng: 0,
      mode: "announcement-only",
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
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { text: "hi" } }),
    );

    expect(res.statusCode).toBe(403);
    expect(chat.postMessage).not.toHaveBeenCalled();
  });

  it("allows a Leader to post even in an announcement-only chapter", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue({
      chapterId: "c1",
      userId: "member1",
      role: "leader",
      mutedByLeader: false,
      selfMuted: false,
      joinedAt: "2026-01-01T00:00:00.000Z",
    });
    vi.mocked(chapters.getChapter).mockResolvedValue({
      id: "c1",
      name: "x",
      city: "x",
      country: "x",
      language: "en",
      timezone: "UTC",
      logoUrl: null,
      groupPhotoUrl: null,
      lat: 0,
      lng: 0,
      mode: "announcement-only",
      createdAt: "2026-01-01T00:00:00.000Z",
      memberCount: 0,
      status: "active",
      defaultMeetingAddress: null,
      meetingInstructions: null,
      stateProvince: null,
      donationUrl: null,
      description: null,
    });
    vi.mocked(chat.postMessage).mockResolvedValue({
      chapterId: "c1",
      id: "m1",
      senderId: "member1",
      senderName: "Member",
      senderProfilePictureUrl: null,
      senderRole: "leader",
      text: "hi",
      sentAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { text: "hi" } }),
    );

    expect(res.statusCode).toBe(201);
    expect(chat.postMessage).toHaveBeenCalledWith("c1", "member1", "Member", null, "leader", "hi");
  });

  it("allows an Admin to post without any membership lookup", async () => {
    vi.mocked(chat.postMessage).mockResolvedValue({
      chapterId: "c1",
      id: "m1",
      senderId: "admin1",
      senderName: "Member",
      senderProfilePictureUrl: null,
      senderRole: "admin",
      text: "hi",
      sentAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({ routeKey: route, claims: asAdmin, pathParameters, body: { text: "hi" } }),
    );

    expect(res.statusCode).toBe(201);
    expect(membership.getMembership).not.toHaveBeenCalled();
    expect(chapters.getChapter).not.toHaveBeenCalled();
  });
});

function membershipFixture(overrides: Partial<Membership>): Membership {
  return {
    chapterId: "c1",
    userId: "member1",
    role: "member" as const,
    mutedByLeader: false,
    selfMuted: false,
    joinedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

// listUpcomingMeetings/listPastMeetings/listPendingReports all need the
// chapter's real timezone now (hasMeetingStarted) - the denormalized
// ChapterSummary from listChapters doesn't carry it, so every route that
// decides past/upcoming fetches the real Chapter. UTC here keeps a
// fixture meeting's stored date/time comparable to a test's own `now`
// without extra offset arithmetic, unless a test is specifically about
// timezone correctness.
function chapterFixture(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: "c1",
    name: "Vancouver",
    city: "Vancouver",
    stateProvince: null,
    country: "Canada",
    language: "en",
    timezone: "UTC",
    logoUrl: null,
    groupPhotoUrl: null,
    lat: 0,
    lng: 0,
    mode: "open",
    createdAt: "2026-01-01T00:00:00.000Z",
    memberCount: 1,
    status: "active",
    defaultMeetingAddress: null,
    meetingInstructions: null,
    description: null,
    donationUrl: null,
    ...overrides,
  };
}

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

describe("GET /chapters/{chapterId}/topic", () => {
  it("returns the topic to a non-member with no membership check", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://x",
      text: "Free Will",
      jumpOffQuestions: "Do you feel free?",
      source: "global",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/topic",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.getMembership).not.toHaveBeenCalled();
    expect(JSON.parse(res.body ?? "{}").jumpOffQuestions).toBe("Do you feel free?");
  });

  it("redacts jumpOffQuestions for a fully anonymous caller (no claims at all)", async () => {
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://x",
      text: "Free Will",
      jumpOffQuestions: "Do you feel free?",
      source: "global",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/topic",
        claims: {},
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    const parsed = JSON.parse(res.body ?? "{}");
    expect(parsed.text).toBe("Free Will");
    expect(parsed.jumpOffQuestions).toBeNull();
  });

  it("returns 404 for a member when no topic has been published or overridden this week", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/topic",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(404);
  });

  it("allows an Admin with no membership at all", async () => {
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://x",
      text: "Free Will",
      jumpOffQuestions: null,
      source: "global",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/topic",
        claims: asAdmin,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.getMembership).not.toHaveBeenCalled();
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
      { chapterId: "c1", date: "2026-02-05", materialized: false } as never,
    ]);
    vi.mocked(meetings.getRsvp).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      userId: "member1",
      rsvpAt: "",
      facilitator: true,
    });
    vi.mocked(meetings.countRsvps).mockResolvedValue(1);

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
    vi.mocked(meetings.getRsvp).mockResolvedValue({
      chapterId: "c1",
      date: "2026-02-05",
      userId: "member1",
      rsvpAt: "x",
    });
    vi.mocked(meetings.countRsvps).mockResolvedValue(3);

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
    vi.mocked(meetings.getRsvp).mockResolvedValue(undefined);
    vi.mocked(meetings.countRsvps).mockResolvedValue(0);
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W52",
      imageUrl: "https://media.example/topic.jpg",
      text: "Stoicism",
      jumpOffQuestions: null,
      source: "global",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/meetings",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(topics.getEffectiveTopic).toHaveBeenCalledWith("c1", "2026-W52");
    const [body] = JSON.parse(res.body ?? "[]");
    expect(body.effectiveTopic.text).toBe("Stoicism");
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
    vi.mocked(reviews.listReviewsForMeeting).mockResolvedValue([
      {
        chapterId: "c1",
        date: "2026-01-01",
        userId: "u1",
        userName: "Alice",
        rating: 5,
        comment: "Great",
      } as never,
    ]);
    vi.mocked(meetings.getRsvp).mockResolvedValue({
      chapterId: "c1",
      date: "2026-01-01",
      userId: "member1",
      rsvpAt: "x",
    });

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

describe("POST /admin/weekly-topic", () => {
  it("announces to chapters without an override and skips chapters with one", async () => {
    vi.mocked(topics.publishGlobalTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://x/topic.jpg",
      text: "Free will",
      jumpOffQuestions: null,
      publishedBy: "admin1",
      publishedAt: "2026-02-05T00:00:00.000Z",
    });
    vi.mocked(chapters.listChapters).mockResolvedValue([
      {
        id: "c1",
        name: "A",
        city: "A",
        country: "A",
        lat: 0,
        lng: 0,
        memberCount: 0,
        createdAt: "x",
        status: "active",
      },
      {
        id: "c2",
        name: "B",
        city: "B",
        country: "B",
        lat: 0,
        lng: 0,
        memberCount: 0,
        createdAt: "x",
        status: "active",
      },
    ]);
    vi.mocked(topics.getChapterOverride).mockImplementation(async (chapterId) =>
      chapterId === "c2"
        ? {
            chapterId: "c2",
            weekId: "2026-W06",
            imageUrl: "https://x/override.jpg",
            text: "Override",
            description: null,
            jumpOffQuestions: null,
            setBy: "leader1",
            setAt: "2026-02-05T00:00:00.000Z",
          }
        : undefined,
    );

    const res = await handler(
      makeEvent({
        routeKey: "POST /admin/weekly-topic",
        claims: asAdmin,
        body: { imageUrl: "https://x/topic.jpg", text: "Free will" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(chat.postMessage).toHaveBeenCalledTimes(1);
    expect(chat.postMessage).toHaveBeenCalledWith(
      "c1",
      "admin1",
      "Member",
      null,
      "admin",
      "This week's topic: Free will",
    );
  });

  it("publishes to selected groups only, as their override, without touching the global topic", async () => {
    vi.mocked(chapters.listChapters).mockResolvedValue([
      { id: "c1" } as never,
      { id: "c2" } as never,
      { id: "c3" } as never,
    ]);

    const res = await handler(
      makeEvent({
        routeKey: "POST /admin/weekly-topic",
        claims: asAdmin,
        body: { imageUrl: "https://x/t.jpg", text: "Justice", chapterIds: ["c1", "c3"] },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(topics.publishGlobalTopic).not.toHaveBeenCalled();
    expect(
      vi
        .mocked(topics.setChapterOverride)
        .mock.calls.map((c) => c[0])
        .sort(),
    ).toEqual(["c1", "c3"]);
    expect(
      vi
        .mocked(chat.postMessage)
        .mock.calls.map((c) => c[0])
        .sort(),
    ).toEqual(["c1", "c3"]);
  });

  it("rejects an empty or unknown group selection with 400", async () => {
    vi.mocked(chapters.listChapters).mockResolvedValue([{ id: "c1" } as never]);
    for (const chapterIds of [[], ["nope"]]) {
      const res = await handler(
        makeEvent({
          routeKey: "POST /admin/weekly-topic",
          claims: asAdmin,
          body: { imageUrl: "y", text: "x", chapterIds },
        }),
      );
      expect(res.statusCode).toBe(400);
    }
    expect(topics.setChapterOverride).not.toHaveBeenCalled();
  });

  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "POST /admin/weekly-topic",
        claims: asMember,
        body: { text: "x", imageUrl: "y" },
      }),
    );
    expect(res.statusCode).toBe(403);
    expect(topics.publishGlobalTopic).not.toHaveBeenCalled();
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

describe("GET /topic-catalog", () => {
  const fiveEntries = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      slug: `topic-${i}`,
      name: `Topic ${i}`,
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
    }));

  beforeEach(() => {
    vi.mocked(topics.listGlobalTopics).mockResolvedValue([]);
  });

  it("returns the full catalog to an Admin", async () => {
    vi.mocked(topicCatalog.listTopics).mockResolvedValue(fiveEntries(8));

    const res = await handler(makeEvent({ routeKey: "GET /topic-catalog", claims: asAdmin }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toHaveLength(8);
    expect(membership.listMemberships).not.toHaveBeenCalled();
  });

  it("returns the full catalog to a Facilitator of any chapter", async () => {
    vi.mocked(topicCatalog.listTopics).mockResolvedValue(fiveEntries(8));
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);

    const res = await handler(makeEvent({ routeKey: "GET /topic-catalog", claims: asMember }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toHaveLength(8);
  });

  it("refuses a plain Member with 403", async () => {
    vi.mocked(topicCatalog.listTopics).mockResolvedValue(fiveEntries(8));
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

    const res = await handler(makeEvent({ routeKey: "GET /topic-catalog", claims: asMember }));

    expect(res.statusCode).toBe(403);
  });

  describe("lastFeaturedAt", () => {
    it("is the most recent publishedAt among weekly topics matching by name, case/whitespace-insensitively", async () => {
      vi.mocked(topicCatalog.listTopics).mockResolvedValue([
        { slug: "free-will", name: "  Free Will  " } as never,
        { slug: "ethics", name: "Ethics" } as never,
      ]);
      vi.mocked(topics.listGlobalTopics).mockResolvedValue([
        { weekId: "2026-W01", text: "free will", publishedAt: "2026-01-04T00:00:00.000Z" } as never,
        { weekId: "2026-W10", text: "Free Will", publishedAt: "2026-03-08T00:00:00.000Z" } as never,
      ]);

      const res = await handler(makeEvent({ routeKey: "GET /topic-catalog", claims: asAdmin }));

      const body = JSON.parse(res.body ?? "[]");
      expect(body.find((e: { slug: string }) => e.slug === "free-will").lastFeaturedAt).toBe(
        "2026-03-08T00:00:00.000Z",
      );
      expect(body.find((e: { slug: string }) => e.slug === "ethics").lastFeaturedAt).toBeNull();
    });
  });
});

describe("POST /topic-catalog", () => {
  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asMember,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(topicCatalog.createTopic).not.toHaveBeenCalled();
  });

  it("creates the entry for a Facilitator (a Leader of any chapter), not just an Admin", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);
    vi.mocked(topicCatalog.createTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asMember,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(topicCatalog.createTopic).toHaveBeenCalledWith("Free Will", null, null, null, null);
  });

  it("creates the entry and records an audit entry for an Admin", async () => {
    vi.mocked(topicCatalog.createTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asAdmin,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(audit.record).toHaveBeenCalledWith("admin1", "topic-catalog.create", "free-will");
    expect(topicCatalog.createTopic).toHaveBeenCalledWith("Free Will", null, null, null, null);
  });

  it("passes imageUrl, jumpOffQuestions, and their Spanish/French translations through when given", async () => {
    vi.mocked(topicCatalog.createTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: "https://x/free-will.jpg",
      jumpOffQuestions: "Do you feel free?",
      jumpOffQuestionsEs: "¿Te sientes libre?",
      jumpOffQuestionsFr: "Te sens-tu libre?",
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asAdmin,
        body: {
          name: "Free Will",
          imageUrl: "https://x/free-will.jpg",
          jumpOffQuestions: "Do you feel free?",
          jumpOffQuestionsEs: "¿Te sientes libre?",
          jumpOffQuestionsFr: "Te sens-tu libre?",
        },
      }),
    );

    expect(topicCatalog.createTopic).toHaveBeenCalledWith(
      "Free Will",
      "https://x/free-will.jpg",
      "Do you feel free?",
      "¿Te sientes libre?",
      "Te sens-tu libre?",
    );
  });

  it("maps a repo validation error to 400, not 500", async () => {
    vi.mocked(topicCatalog.createTopic).mockRejectedValue(
      new Error("must contain at least one letter"),
    );

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asAdmin,
        body: { name: "&&&" },
      }),
    );

    expect(res.statusCode).toBe(400);
  });
});

describe("PUT /topic-catalog/{slug}", () => {
  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    const res = await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asMember,
        pathParameters: { slug: "free-will" },
        body: { jumpOffQuestions: "New questions" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(topicCatalog.updateTopic).not.toHaveBeenCalled();
  });

  it("updates for a Facilitator (a Leader of any chapter), not just an Admin", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);
    vi.mocked(topicCatalog.updateTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: "New questions",
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asMember,
        pathParameters: { slug: "free-will" },
        body: { jumpOffQuestions: "New questions" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(topicCatalog.updateTopic).toHaveBeenCalledWith("free-will", {
      jumpOffQuestions: "New questions",
    });
  });

  it("updates only the given fields for an Admin", async () => {
    vi.mocked(topicCatalog.updateTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asAdmin,
        pathParameters: { slug: "free-will" },
        body: { jumpOffQuestions: "New questions" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(topicCatalog.updateTopic).toHaveBeenCalledWith("free-will", {
      jumpOffQuestions: "New questions",
    });
    expect(audit.record).toHaveBeenCalledWith("admin1", "topic-catalog.update", "free-will");
  });

  it("passes jumpOffQuestionsEs/Fr through as their own edit fields", async () => {
    vi.mocked(topicCatalog.updateTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: "¿Te sientes libre?",
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asAdmin,
        pathParameters: { slug: "free-will" },
        body: { jumpOffQuestionsEs: "¿Te sientes libre?" },
      }),
    );

    expect(topicCatalog.updateTopic).toHaveBeenCalledWith("free-will", {
      jumpOffQuestionsEs: "¿Te sientes libre?",
    });
  });

  it("maps a repo not-found error to 404", async () => {
    vi.mocked(topicCatalog.updateTopic).mockRejectedValue(new Error("Topic missing not found"));

    const res = await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asAdmin,
        pathParameters: { slug: "missing" },
        body: { jumpOffQuestions: "x" },
      }),
    );

    expect(res.statusCode).toBe(404);
  });
});

describe("GET /topic-catalog/photo-upload-url", () => {
  // Only the auth gate is tested here, matching every other photo-upload-
  // url route in this file - actually presigning (media/presign.ts) needs
  // real AWS credentials to compute a SigV4 signature, which this test
  // environment doesn't have.
  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    const res = await handler(
      makeEvent({ routeKey: "GET /topic-catalog/photo-upload-url", claims: asMember }),
    );
    expect(res.statusCode).toBe(403);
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
      vi.mocked(meetings.getRsvp).mockImplementation((_c, date) =>
        Promise.resolve(date === "2026-01-12" ? undefined : ({ userId: "member1" } as never)),
      );
      vi.mocked(reviews.getReview).mockImplementation((_c, date) =>
        Promise.resolve(date === "2026-01-14" ? ({ rating: 5 } as never) : undefined),
      );
      vi.mocked(reviews.isReviewDismissed).mockImplementation((_c, date) =>
        Promise.resolve(date === "2026-01-13"),
      );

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
    } finally {
      vi.useRealTimers();
    }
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

describe("POST /topic-suggestions", () => {
  it("returns 404 when the topicSuggestions flag is off", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-suggestions",
        claims: asMember,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(404);
    expect(topicSuggestions.createSuggestion).not.toHaveBeenCalled();
  });

  it("creates a suggestion attributed to the caller when the flag is on", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });
    vi.mocked(topicSuggestions.createSuggestion).mockResolvedValue({
      id: "s1",
      name: "Free Will",
      jumpOffQuestions: null,
      suggestedBy: "member1",
      suggestedByName: "Member",
      status: "pending",
      approvedSlug: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      decidedAt: null,
      decidedBy: null,
    });

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-suggestions",
        claims: asMember,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(topicSuggestions.createSuggestion).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Free Will", suggestedBy: "member1" }),
    );
  });
});

describe("GET /admin/topic-suggestions", () => {
  it("rejects a non-Admin with 403", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });

    const res = await handler(
      makeEvent({ routeKey: "GET /admin/topic-suggestions", claims: asMember }),
    );

    expect(res.statusCode).toBe(403);
  });

  it("returns 404 when the flag is off, even for an Admin", async () => {
    const res = await handler(
      makeEvent({ routeKey: "GET /admin/topic-suggestions", claims: asAdmin }),
    );

    expect(res.statusCode).toBe(404);
  });
});

describe("PUT /admin/topic-suggestions/{id}/approve", () => {
  it("creates a topic-catalog entry and marks the suggestion approved", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });
    vi.mocked(topicSuggestions.getSuggestion).mockResolvedValue({
      id: "s1",
      name: "Free Will",
      jumpOffQuestions: null,
      suggestedBy: "member1",
      suggestedByName: "Member",
      status: "pending",
      approvedSlug: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      decidedAt: null,
      decidedBy: null,
    });
    vi.mocked(topicCatalog.createTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    vi.mocked(topicSuggestions.decideSuggestion).mockResolvedValue({
      id: "s1",
      name: "Free Will",
      jumpOffQuestions: null,
      suggestedBy: "member1",
      suggestedByName: "Member",
      status: "approved",
      approvedSlug: "free-will",
      createdAt: "2026-01-01T00:00:00.000Z",
      decidedAt: "2026-01-02T00:00:00.000Z",
      decidedBy: "admin1",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/topic-suggestions/{id}/approve",
        claims: asAdmin,
        pathParameters: { id: "s1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(topicCatalog.createTopic).toHaveBeenCalledWith("Free Will", null, null);
    expect(topicSuggestions.decideSuggestion).toHaveBeenCalledWith(
      "s1",
      "approved",
      "admin1",
      "free-will",
    );
    expect(audit.record).toHaveBeenCalledWith("admin1", "topic-suggestion.approve", "s1");
  });

  it("returns 404 when the suggestion doesn't exist", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });
    vi.mocked(topicSuggestions.getSuggestion).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/topic-suggestions/{id}/approve",
        claims: asAdmin,
        pathParameters: { id: "nope" },
      }),
    );

    expect(res.statusCode).toBe(404);
    expect(topicCatalog.createTopic).not.toHaveBeenCalled();
  });
});

describe("PUT /admin/topic-suggestions/{id}/reject", () => {
  it("marks the suggestion rejected", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });
    vi.mocked(topicSuggestions.decideSuggestion).mockResolvedValue({
      id: "s1",
      name: "Free Will",
      jumpOffQuestions: null,
      suggestedBy: "member1",
      suggestedByName: "Member",
      status: "rejected",
      approvedSlug: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      decidedAt: "2026-01-02T00:00:00.000Z",
      decidedBy: "admin1",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/topic-suggestions/{id}/reject",
        claims: asAdmin,
        pathParameters: { id: "s1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(topicSuggestions.decideSuggestion).toHaveBeenCalledWith("s1", "rejected", "admin1");
  });
});

describe("POST /chapters/{chapterId}/members/{userId}/ban", () => {
  const route = "POST /chapters/{chapterId}/members/{userId}/ban";
  const pathParameters = { chapterId: "c1", userId: "u2" };

  it("returns 404 when the banishment flag is off", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(404);
    expect(membership.banMember).not.toHaveBeenCalled();
  });

  it("rejects a plain Member with 403, even when the flag is on", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, banishment: true });
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "member" }));

    const res = await handler(makeEvent({ routeKey: route, claims: asMember, pathParameters }));

    expect(res.statusCode).toBe(403);
  });

  it("bans the target member for a Leader and records an audit entry", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, banishment: true });
    vi.mocked(membership.getMembership)
      .mockResolvedValueOnce(membershipFixture({ role: "leader" })) // requireLeaderOrAdmin
      .mockResolvedValueOnce({ ...membershipFixture({ role: "member" }), userName: "Bob" }); // target lookup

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
    expect(audit.record).toHaveBeenCalledWith("member1", "member.ban", "c1:u2");
  });
});

describe("DELETE /chapters/{chapterId}/members/{userId}/ban", () => {
  it("rejects a Leader - unban is Admin-only", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, banishment: true });

    const res = await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/members/{userId}/ban",
        claims: asMember,
        pathParameters: { chapterId: "c1", userId: "u2" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(membership.unbanMember).not.toHaveBeenCalled();
  });

  it("unbans for an Admin", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, banishment: true });

    const res = await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/members/{userId}/ban",
        claims: asAdmin,
        pathParameters: { chapterId: "c1", userId: "u2" },
      }),
    );

    expect(res.statusCode).toBe(204);
    expect(membership.unbanMember).toHaveBeenCalledWith("c1", "u2");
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

describe("spots, waitlist and RSVP history", () => {
  const pathParameters = { chapterId: "c1", date: "2026-10-17" };
  const meeting = {
    chapterId: "c1",
    date: "2026-10-17",
    time: "14:00",
    address: "1 Main St",
    source: "manual",
    materialized: true,
  };
  const withSettings = (settings: Record<string, unknown>) =>
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue({
      ...meeting,
      rsvpSettings: { ...DEFAULT_RSVP_SETTINGS, ...settings },
    } as never);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(chapters.getChapter).mockResolvedValue(chapterFixture());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("logs a plain RSVP with how far ahead it was made", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(204);
    expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-10-17", "member1");
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "going", userId: "member1", hoursBefore: 50 }),
    );
  });

  it("refuses a full meeting with no waitlist", async () => {
    withSettings({ capacity: 2 });
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}, {}] as never);
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(409);
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("puts a full meeting's new RSVP on the waitlist instead", async () => {
    withSettings({ capacity: 2, waitlist: true });
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}, {}] as never);
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ status: "waitlisted" });
    expect(tracking.joinWaitlist).toHaveBeenCalledWith("c1", "2026-10-17", "member1");
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("refuses new RSVPs once they've closed", async () => {
    withSettings({ closeHoursBefore: 72 });
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(400);
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("logs a cancel inside the late window as late, and hands the spot to the next in line", async () => {
    vi.setSystemTime(new Date("2026-10-16T22:00:00Z")); // 16h before
    withSettings({ capacity: 2, waitlist: true, autoPromote: true });
    vi.mocked(meetings.getRsvp).mockResolvedValue({ userId: "member1" } as never);
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}] as never);
    vi.mocked(tracking.listWaitlist).mockResolvedValue([
      { chapterId: "c1", date: "2026-10-17", userId: "next1", joinedAt: "x" },
    ]);
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(204);
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "cancelled", late: true, hoursBefore: 16 }),
    );
    expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-10-17", "next1");
    expect(tracking.leaveWaitlist).toHaveBeenCalledWith("c1", "2026-10-17", "next1");
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "next1", type: "waitlist_promoted" }),
    );
  });

  it("doesn't auto-promote once RSVPs have closed", async () => {
    vi.setSystemTime(new Date("2026-10-17T12:00:00Z"));
    withSettings({ capacity: 2, waitlist: true, autoPromote: true, closeHoursBefore: 4 });
    vi.mocked(meetings.getRsvp).mockResolvedValue({ userId: "member1" } as never);
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([{}] as never);
    vi.mocked(tracking.listWaitlist).mockResolvedValue([
      { chapterId: "c1", date: "2026-10-17", userId: "next1", joinedAt: "x" },
    ]);
    await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(meetings.rsvp).not.toHaveBeenCalled();
  });

  it("leaving the waitlist is not a cancellation", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    vi.mocked(tracking.getWaitlistEntry).mockResolvedValue({ userId: "member1" } as never);
    await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters,
      }),
    );
    expect(tracking.leaveWaitlist).toHaveBeenCalledWith("c1", "2026-10-17", "member1");
    expect(meetings.cancelRsvp).not.toHaveBeenCalled();
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "left_waitlist" }),
    );
  });

  it("lets only a Facilitator give someone a waitlist spot", async () => {
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    const route = "POST /chapters/{chapterId}/meetings/{date}/waitlist/{userId}/promote";
    const params = { ...pathParameters, userId: "w1" };
    const denied = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters: params }),
    );
    expect(denied.statusCode).toBe(403);

    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(tracking.getWaitlistEntry).mockResolvedValue({ userId: "w1" } as never);
    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters: params }),
    );
    expect(res.statusCode).toBe(204);
    expect(meetings.rsvp).toHaveBeenCalledWith("c1", "2026-10-17", "w1");
    expect(tracking.logRsvpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "promoted", userId: "w1", by: "member1" }),
    );
  });

  it("finishing check-in flags whoever wasn't ticked off and records the headcount", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    withSettings({ checkIn: true });
    vi.mocked(meetings.listGoingMemberRsvps).mockResolvedValue([
      { userId: "a" },
      { userId: "b" },
      { userId: "c" },
    ] as never);
    vi.mocked(tracking.listCheckIns).mockResolvedValue([
      { userId: "a", status: "here" },
      { userId: "walkin", status: "here" },
    ] as never);
    vi.mocked(tracking.setCheckIn).mockImplementation(
      async (chapterId, date, userId, status, by) => ({
        chapterId,
        date,
        userId,
        status,
        by,
        at: "now",
      }),
    );
    const res = await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/meetings/{date}/check-in/finish",
        claims: asMember,
        pathParameters,
        body: { outcomes: { c: "excused" } },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "{}")).toEqual({ attendanceCount: 2, noShows: 1 });
    expect(tracking.setCheckIn).toHaveBeenCalledWith("c1", "2026-10-17", "b", "no_show", "member1");
    expect(tracking.setCheckIn).toHaveBeenCalledWith("c1", "2026-10-17", "c", "excused", "member1");
    expect(meetings.reportAttendance).toHaveBeenCalledWith("c1", "2026-10-17", {
      attendanceCount: 2,
    });
  });

  it("refuses check-in on a meeting that hasn't turned it on", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    const res = await handler(
      makeEvent({
        routeKey: "PUT /chapters/{chapterId}/meetings/{date}/check-in/{userId}",
        claims: asMember,
        pathParameters: { ...pathParameters, userId: "a" },
        body: { here: true },
      }),
    );
    expect(res.statusCode).toBe(400);
    expect(tracking.setCheckIn).not.toHaveBeenCalled();
  });

  it("keeps the RSVP report and member history Facilitator-only", async () => {
    for (const routeKey of [
      "GET /chapters/{chapterId}/rsvp-report",
      "GET /chapters/{chapterId}/rsvp-export",
      "GET /chapters/{chapterId}/members/{userId}/rsvp-history",
      "GET /chapters/{chapterId}/meetings/{date}/rsvp-queue",
    ]) {
      const res = await handler(
        makeEvent({
          routeKey,
          claims: asMember,
          pathParameters: { ...pathParameters, userId: "x" },
        }),
      );
      expect(res.statusCode).toBe(403);
    }
  });

  it("builds the report from the log, worst record first", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.listPastMeetings).mockResolvedValue([
      { date: "2026-10-10", time: "14:00" },
      { date: "2026-10-03", time: "14:00" },
    ] as never);
    vi.mocked(meetings.listGoingMemberRsvps).mockImplementation(async (_c, date) =>
      date === "2026-10-10" ? ([{ userId: "good" }] as never) : ([] as never),
    );
    vi.mocked(tracking.listCheckIns).mockResolvedValue([]);
    vi.mocked(membership.listMembers).mockResolvedValue([
      membershipFixture({ userId: "good", userName: "Good" }),
      membershipFixture({ userId: "hog", userName: "Hog" }),
    ]);
    vi.mocked(tracking.listRsvpLog).mockResolvedValue([
      {
        chapterId: "c1",
        date: "2026-10-03",
        userId: "hog",
        action: "going",
        at: "1",
        hoursBefore: 300,
      },
      {
        chapterId: "c1",
        date: "2026-10-03",
        userId: "hog",
        action: "cancelled",
        at: "2",
        hoursBefore: 16,
        late: true,
      },
    ]);
    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/rsvp-report",
        claims: asMember,
        pathParameters,
      }),
    );
    const report = JSON.parse(res.body ?? "{}");
    expect(report.meetings.map((m: { date: string }) => m.date)).toEqual([
      "2026-10-03",
      "2026-10-10",
    ]);
    expect(report.members.map((m: { userName: string }) => m.userName)).toEqual(["Hog", "Good"]);
    expect(report.members[0].outcomes).toEqual(["late_cancel", "none"]);
    expect(report.members[1].outcomes).toEqual(["none", "rsvped"]);
  });

  it("validates a meeting's settings on edit and never notifies RSVPs about them", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({ role: "leader" }));
    vi.mocked(meetings.getMeetingOrVirtual).mockResolvedValue(meeting as never);
    vi.mocked(meetings.updateMeetingDetails).mockResolvedValue(meeting as never);
    const route = "PUT /chapters/{chapterId}/meetings/{date}";
    const bad = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { rsvpSettings: { capacity: -1 } },
      }),
    );
    expect(bad.statusCode).toBe(400);
    const ok = await handler(
      makeEvent({
        routeKey: route,
        claims: asMember,
        pathParameters,
        body: { rsvpSettings: { capacity: 30, checkIn: true } },
      }),
    );
    expect(ok.statusCode).toBe(200);
    expect(meetings.updateMeetingDetails).toHaveBeenCalledWith(
      "c1",
      "2026-10-17",
      expect.objectContaining({
        rsvpSettings: expect.objectContaining({ capacity: 30, checkIn: true }),
      }),
    );
    expect(notifications.createNotification).not.toHaveBeenCalled();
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

describe("Member activity log", () => {
  it("records joining and leaving a group", async () => {
    vi.mocked(membership.joinChapter).mockResolvedValue(membershipFixture({}));
    const pathParameters = { chapterId: "c1" };

    await handler(
      makeEvent({
        routeKey: "POST /chapters/{chapterId}/membership",
        claims: asMember,
        pathParameters,
      }),
    );
    await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/membership",
        claims: asMember,
        pathParameters,
      }),
    );

    expect(audit.recordActivity).toHaveBeenCalledWith("member1", "chapter.join", "c1");
    expect(audit.recordActivity).toHaveBeenCalledWith("member1", "chapter.leave", "c1");
  });

  it("records a new RSVP but not a repeat of one they already had", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    const event = makeEvent({
      routeKey: "POST /chapters/{chapterId}/meetings/{date}/rsvp",
      claims: asMember,
      pathParameters: { chapterId: "c1", date: "2026-02-05" },
    });

    await handler(event);
    expect(audit.recordActivity).toHaveBeenCalledWith("member1", "meeting.rsvp", "c1:2026-02-05");

    vi.mocked(audit.recordActivity).mockClear();
    vi.mocked(meetings.getRsvp).mockResolvedValue({ userId: "member1" } as never);
    await handler(event);
    expect(audit.recordActivity).not.toHaveBeenCalled();
  });

  it("records cancelling an RSVP", async () => {
    vi.mocked(meetings.getRsvp).mockResolvedValue({ userId: "member1" } as never);

    await handler(
      makeEvent({
        routeKey: "DELETE /chapters/{chapterId}/meetings/{date}/rsvp",
        claims: asMember,
        pathParameters: { chapterId: "c1", date: "2026-02-05" },
      }),
    );

    expect(audit.recordActivity).toHaveBeenCalledWith(
      "member1",
      "meeting.rsvp.cancel",
      "c1:2026-02-05",
    );
  });

  it("records which profile fields changed, not their values", async () => {
    vi.mocked(profile.setProfile).mockResolvedValue({ userId: "u1", displayName: "Phil Sopher" });

    await handler(
      makeEvent({
        routeKey: "PUT /me/profile",
        claims: { sub: "u1" },
        body: { firstName: "Phil", lastName: "Sopher", profilePictureUrl: "https://x/p.jpg" },
      }),
    );

    expect(audit.recordActivity).toHaveBeenCalledWith("u1", "profile.update", "name, photo");
  });

  it("records a sign-up on a brand-new account's first request", async () => {
    vi.mocked(profile.markFirstSeen).mockResolvedValue(true);
    vi.mocked(users.getUserCreatedAt).mockResolvedValue(new Date(Date.now() - 60_000));
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    await handler(
      makeEvent({
        routeKey: "GET /me/memberships",
        claims: { sub: "new1", phone_number: "+447700900000" },
      }),
    );

    expect(audit.recordActivity).toHaveBeenCalledWith("new1", "user.signup", "phone:web");
  });

  it.each([
    [{ identities: "[map[dateCreated:1 providerName:Google providerType:Google]]" }, "google"],
    [{ email: "new@example.com" }, "email"],
  ])("names how the account signed up", async (claims, method) => {
    vi.mocked(profile.markFirstSeen).mockResolvedValue(true);
    vi.mocked(users.getUserCreatedAt).mockResolvedValue(new Date(Date.now() - 60_000));
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    await handler(
      makeEvent({ routeKey: "GET /me/memberships", claims: { sub: "new1", ...claims } }),
    );

    expect(audit.recordActivity).toHaveBeenCalledWith("new1", "user.signup", `${method}:web`);
  });

  it("records which app a new account signed up from", async () => {
    vi.mocked(profile.markFirstSeen).mockResolvedValue(true);
    vi.mocked(users.getUserCreatedAt).mockResolvedValue(new Date(Date.now() - 60_000));
    vi.mocked(membership.listMemberships).mockResolvedValue([]);
    const event = makeEvent({
      routeKey: "GET /me/memberships",
      claims: { sub: "new1", email: "a@x.com" },
    });
    event.headers = { origin: "https://localhost" };

    await handler(event);

    expect(profile.setSignUpPlatform).toHaveBeenCalledWith("new1", "android");
    expect(audit.recordActivity).toHaveBeenCalledWith("new1", "user.signup", "email:android");
  });

  it("only stamps an older account seen for the first time, without calling it a sign-up", async () => {
    vi.mocked(profile.markFirstSeen).mockResolvedValue(true);
    vi.mocked(users.getUserCreatedAt).mockResolvedValue(new Date("2026-01-01T00:00:00Z"));
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    await handler(makeEvent({ routeKey: "GET /me/memberships", claims: { sub: "old1" } }));

    expect(profile.markFirstSeen).toHaveBeenCalledWith("old1");
    expect(profile.setSignUpPlatform).not.toHaveBeenCalled();
    expect(audit.recordActivity).not.toHaveBeenCalled();
  });

  it("skips the first-seen write once the profile has it", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue({
      userId: "u1",
      firstSeenAt: "2026-10-01T00:00:00Z",
    });
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    await handler(makeEvent({ routeKey: "GET /me/memberships", claims: { sub: "u1" } }));

    expect(profile.markFirstSeen).not.toHaveBeenCalled();
  });

  it("serves the activity log to an Admin with ?log=activity", async () => {
    vi.mocked(audit.list).mockResolvedValue({ entries: [], nextCursor: undefined });

    const res = await handler(
      makeEvent({
        routeKey: "GET /admin/audit-log",
        claims: asAdmin,
        queryStringParameters: { log: "activity" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(audit.list).toHaveBeenCalledWith(undefined, undefined, "activity");
  });
});
