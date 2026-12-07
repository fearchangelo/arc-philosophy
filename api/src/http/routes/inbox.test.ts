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
vi.mock("../../inbox/repo.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../inbox/repo.js")>()),
  getThread: vi.fn(),
  getMessage: vi.fn(),
  changeMessage: vi.fn(),
  refreshEntrySnippets: vi.fn(),
}));

import * as membership from "../../chapters/membership-repo.js";
import * as inbox from "../../inbox/repo.js";
import { handler } from "../handler.js";
import { makeEvent, resetRouteMocks } from "./test-setup.js";
import type { InboxMessage, InboxThread } from "../../types.js";

beforeEach(resetRouteMocks);

const message = {
  id: "msg1",
  threadId: "a-1",
  chapterId: "c1",
  senderId: "lead",
  sentAt: "2026-12-04T23:30:00Z",
  body: "Hi!",
} as InboxMessage;

const announcement = {
  id: "a-1",
  kind: "announcement",
  chapterId: "c1",
  chapterName: "London",
  subject: "Full",
  createdBy: "lead",
  createdAt: "2026-12-04T23:30:00Z",
  recipients: [
    { userId: "zain", name: "Zain" },
    { userId: "mike", name: "Mike" },
  ],
} as InboxThread;

const pathParameters = { threadId: "a-1", messageId: "msg1" };

describe("editing and deleting inbox messages", () => {
  it("edits an announcement in every recipient's conversation too", async () => {
    vi.mocked(inbox.getThread).mockResolvedValue(announcement);
    vi.mocked(inbox.getMessage).mockResolvedValue(message);
    const res = await handler(
      makeEvent({
        routeKey: "PUT /me/inbox/{threadId}/messages/{messageId}",
        claims: { sub: "lead" },
        pathParameters,
        body: { body: "Hello again" },
      }),
    );
    expect(res.statusCode).toBe(204);
    expect(vi.mocked(inbox.changeMessage).mock.calls).toEqual([
      ["a-1", "msg1", "Hello again"],
      ["m-c1-zain", "msg1", "Hello again"],
      ["m-c1-mike", "msg1", "Hello again"],
    ]);
  });

  it("deletes a message in a member's conversation, refreshing everyone's Inbox row", async () => {
    vi.mocked(inbox.getThread).mockResolvedValue({
      ...announcement,
      id: "m-c1-zain",
      kind: "member",
      memberId: "zain",
      recipients: undefined,
    });
    vi.mocked(inbox.getMessage).mockResolvedValue({ ...message, threadId: "m-c1-zain" });
    vi.mocked(membership.listLeaders).mockResolvedValue([
      { userId: "lead" },
      { userId: "co" },
    ] as Awaited<ReturnType<typeof membership.listLeaders>>);
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /me/inbox/{threadId}/messages/{messageId}",
        claims: { sub: "lead" },
        pathParameters: { threadId: "m-c1-zain", messageId: "msg1" },
      }),
    );
    expect(res.statusCode).toBe(204);
    expect(inbox.changeMessage).toHaveBeenCalledWith("m-c1-zain", "msg1", null);
    expect(vi.mocked(inbox.refreshEntrySnippets).mock.calls[0]![1]).toEqual([
      "zain",
      "lead",
      "lead",
      "co",
    ]);
  });

  it("refuses to change someone else's message", async () => {
    vi.mocked(inbox.getThread).mockResolvedValue(announcement);
    vi.mocked(inbox.getMessage).mockResolvedValue(message);
    const res = await handler(
      makeEvent({
        routeKey: "DELETE /me/inbox/{threadId}/messages/{messageId}",
        claims: { sub: "zain" },
        pathParameters,
      }),
    );
    expect(res.statusCode).toBe(403);
    expect(inbox.changeMessage).not.toHaveBeenCalled();
  });
});
