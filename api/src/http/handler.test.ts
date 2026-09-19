import { beforeEach, describe, expect, it, vi } from "vitest";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";

vi.mock("../chapters/repo.js");
vi.mock("../chapters/membership-repo.js");
vi.mock("../chat/repo.js");
vi.mock("../admin/audit-repo.js");

import * as chapters from "../chapters/repo.js";
import * as membership from "../chapters/membership-repo.js";
import * as chat from "../chat/repo.js";
import * as audit from "../admin/audit-repo.js";
import { handler } from "./handler.js";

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
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

const asAdmin = { sub: "admin1", "cognito:groups": ["Admins"] };
const asMember = { sub: "member1" };

beforeEach(() => {
  vi.clearAllMocks();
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
});

describe("GET /admin/audit-log", () => {
  it("rejects a non-Admin with 403", async () => {
    const res = await handler(makeEvent({ routeKey: "GET /admin/audit-log", claims: asMember }));
    expect(res.statusCode).toBe(403);
    expect(audit.list).not.toHaveBeenCalled();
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
    });
    vi.mocked(chat.postMessage).mockResolvedValue({
      chapterId: "c1",
      id: "m1",
      senderId: "member1",
      senderRole: "leader",
      text: "hi",
      sentAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({ routeKey: route, claims: asMember, pathParameters, body: { text: "hi" } }),
    );

    expect(res.statusCode).toBe(201);
    expect(chat.postMessage).toHaveBeenCalledWith("c1", "member1", "leader", "hi");
  });

  it("allows an Admin to post without any membership lookup", async () => {
    vi.mocked(chat.postMessage).mockResolvedValue({
      chapterId: "c1",
      id: "m1",
      senderId: "admin1",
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
