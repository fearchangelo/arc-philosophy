import { beforeEach, describe, expect, it, vi } from "vitest";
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
import * as meetings from "../meetings/repo.js";
import * as profile from "../profile/repo.js";
import * as audit from "../admin/audit-repo.js";
import * as users from "../admin/users-repo.js";
import { checkRateLimit } from "../auth/rate-limit.js";
import { handler } from "./handler.js";
import {
  makeEvent,
  asAdmin,
  asMember,
  resetRouteMocks,
  membershipFixture,
} from "./routes/test-setup.js";

beforeEach(resetRouteMocks);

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

describe("a suspended account", () => {
  const suspended = { userId: "member1", firstSeenAt: "x", suspendedAt: "2026-12-01T00:00:00Z" };

  it("is refused everything about groups and meetings, with a code the app recognizes", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue(suspended);
    for (const routeKey of [
      "GET /chapters",
      "GET /chapters/{chapterId}",
      "GET /chapters/{chapterId}/meetings",
      "POST /chapters/{chapterId}/membership",
      "GET /me/memberships",
      "GET /me/notifications",
      "GET /me/inbox",
      "POST /me/devices",
    ]) {
      const res = await handler(
        makeEvent({ routeKey, claims: asMember, pathParameters: { chapterId: "c1" } }),
      );
      expect(res.statusCode, routeKey).toBe(403);
      expect(JSON.parse(res.body ?? "{}").code, routeKey).toBe("suspended");
    }
    expect(chapters.listChapters).not.toHaveBeenCalled();
    expect(membership.joinChapter).not.toHaveBeenCalled();
  });

  it("can still see and edit its profile, and export or delete its data", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue(suspended);
    vi.mocked(profile.setProfile).mockResolvedValue({ userId: "member1" });

    const mine = await handler(makeEvent({ routeKey: "GET /me/profile", claims: asMember }));
    expect(mine.statusCode).toBe(200);
    expect(JSON.parse(mine.body ?? "{}").suspended).toBe(true);

    for (const routeKey of ["GET /me/data-export", "DELETE /me/account", "DELETE /me/devices"]) {
      const res = await handler(makeEvent({ routeKey, claims: asMember, body: { token: "t" } }));
      expect(res.statusCode, routeKey).toBeLessThan(300);
    }
    const edit = await handler(
      makeEvent({ routeKey: "PUT /me/profile", claims: asMember, body: { language: "pt" } }),
    );
    expect(edit.statusCode).toBe(200);
  });

  it("is told it's not suspended otherwise", async () => {
    vi.mocked(profile.getProfile).mockResolvedValue({ userId: "member1", firstSeenAt: "x" });
    const res = await handler(makeEvent({ routeKey: "GET /me/profile", claims: asMember }));
    expect(JSON.parse(res.body ?? "{}").suspended).toBe(false);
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
