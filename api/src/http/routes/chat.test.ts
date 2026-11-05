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
import * as audit from "../../admin/audit-repo.js";
import { handler } from "../handler.js";
import type { Membership } from "../../types.js";
import { makeEvent, asAdmin, asMember, resetRouteMocks } from "./test-setup.js";

beforeEach(resetRouteMocks);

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
    const actual = await vi.importActual<typeof chat>("../../chat/repo.js");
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
    const actual = await vi.importActual<typeof chat>("../../chat/repo.js");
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
