import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../chapters/membership-repo.js");
vi.mock("../meetings/repo.js");
vi.mock("../meetings/rsvp-tracking.js");
vi.mock("../profile/repo.js");
vi.mock("../push/send.js");
vi.mock("./repo.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./repo.js")>()),
  putThread: vi.fn(),
  addMessage: vi.fn(),
  putEntries: vi.fn(),
  getThread: vi.fn(),
}));

import * as membership from "../chapters/membership-repo.js";
import * as meetings from "../meetings/repo.js";
import * as tracking from "../meetings/rsvp-tracking.js";
import * as profile from "../profile/repo.js";
import * as inbox from "./repo.js";
import { parseAudience, resolveAudience, sendAnnouncement, sendMemberMessage } from "./send.js";
import type { Chapter, InboxMessage, Membership, UserProfile } from "../types.js";

function member(userId: string, role: "member" | "leader" = "member"): Membership {
  return {
    chapterId: "c1",
    userId,
    userName: userId,
    role,
    mutedByLeader: false,
    selfMuted: false,
    joinedAt: "2026-01-01T00:00:00Z",
  };
}

const chapter = { id: "c1", name: "Montreal" } as Chapter;
const sender = { userId: "lead", name: "Lea", profilePictureUrl: null, role: "leader" as const };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(membership.listMembers).mockResolvedValue([
    member("lead", "leader"),
    member("a"),
    member("b"),
    member("c"),
    member("d"),
  ]);
});

describe("parseAudience", () => {
  it("accepts each audience shape and rejects incomplete ones", () => {
    expect(parseAudience({ type: "all" })).toEqual({ type: "all" });
    expect(parseAudience({ type: "active", days: 30 })).toEqual({ type: "active", days: 30 });
    expect(parseAudience({ type: "rsvp", date: "2026-10-23", statuses: ["no", "bogus"] })).toEqual({
      type: "rsvp",
      date: "2026-10-23",
      statuses: ["no"],
    });
    expect(() => parseAudience({ type: "custom", userIds: [] })).toThrow();
    expect(() => parseAudience({ type: "inactive", days: 0 })).toThrow();
    expect(() => parseAudience({ type: "rsvp", date: "2026-10-23", statuses: [] })).toThrow();
    expect(() => parseAudience({ type: "everyone" })).toThrow();
  });
});

describe("resolveAudience", () => {
  it("never includes the sender", async () => {
    const all = await resolveAudience("c1", { type: "all" }, "lead");
    expect(all.map((m) => m.userId)).toEqual(["a", "b", "c", "d"]);
  });

  it("splits members by when they last used the app; never-seen counts as inactive", async () => {
    const now = new Date("2026-10-17T00:00:00Z");
    vi.mocked(profile.getProfiles).mockResolvedValue(
      new Map([
        ["a", { userId: "a", lastActiveAt: "2026-10-15T00:00:00Z" }],
        ["b", { userId: "b", lastActiveAt: "2026-08-01T00:00:00Z" }],
      ] as Array<[string, UserProfile]>),
    );
    const active = await resolveAudience("c1", { type: "active", days: 30 }, "lead", now);
    const inactive = await resolveAudience("c1", { type: "inactive", days: 30 }, "lead", now);
    expect(active.map((m) => m.userId)).toEqual(["a"]);
    expect(inactive.map((m) => m.userId)).toEqual(["b", "c", "d"]);
  });

  it("picks by RSVP answer to a meeting - going, not going, waitlisted, or no answer", async () => {
    vi.mocked(meetings.listRsvps).mockResolvedValue([
      { chapterId: "c1", date: "2026-10-23", userId: "a", rsvpAt: "x" },
    ]);
    vi.mocked(tracking.listDeclines).mockResolvedValue([
      { chapterId: "c1", date: "2026-10-23", userId: "b", declinedAt: "x" },
    ]);
    vi.mocked(tracking.listWaitlist).mockResolvedValue([
      { chapterId: "c1", date: "2026-10-23", userId: "c", joinedAt: "x" },
    ]);
    const pick = async (statuses: Array<"yes" | "no" | "waitlist" | "none">) =>
      (await resolveAudience("c1", { type: "rsvp", date: "2026-10-23", statuses }, "lead")).map(
        (m) => m.userId,
      );
    expect(await pick(["yes"])).toEqual(["a"]);
    expect(await pick(["no", "waitlist"])).toEqual(["b", "c"]);
    expect(await pick(["none"])).toEqual(["d"]);
  });
});

describe("sendAnnouncement", () => {
  it("lands in each recipient's own conversation, and the sender keeps one 'sent' copy", async () => {
    vi.mocked(inbox.addMessage).mockResolvedValue({ id: "msg1" } as InboxMessage);
    // "a" has talked to the Facilitators before; "b" hasn't.
    vi.mocked(inbox.getThread).mockImplementation(async (id) =>
      id === "m-c1-a"
        ? {
            id,
            kind: "member",
            chapterId: "c1",
            chapterName: "Montreal",
            subject: "Hello",
            memberId: "a",
            createdBy: "a",
            createdAt: "2026-01-01T00:00:00Z",
          }
        : undefined,
    );
    const thread = await sendAnnouncement({
      chapter,
      sender,
      subject: "Reminder",
      body: "**See you** Friday",
      recipients: [member("a"), member("b")],
    });
    expect(thread).toMatchObject({
      kind: "announcement",
      recipientCount: 2,
      recipients: [
        { userId: "a", name: "a" },
        { userId: "b", name: "b" },
      ],
    });
    // Only "b" needed a new conversation.
    const created = vi.mocked(inbox.putThread).mock.calls.map((c) => c[0].id);
    expect(created).toEqual([thread.id, "m-c1-b"]);
    // The copies keep the original's id, carry the subject and point back.
    const copies = vi
      .mocked(inbox.addMessage)
      .mock.calls.slice(1)
      .map((c) => c[0]);
    expect(copies.map((c) => [c.threadId, c.id, c.subject, c.announcementId])).toEqual([
      ["m-c1-a", "msg1", "Reminder", thread.id],
      ["m-c1-b", "msg1", "Reminder", thread.id],
    ]);
    const entries = vi.mocked(inbox.putEntries).mock.calls[0]![0];
    expect(entries.map((e) => [e.userId, e.threadId, e.unread, Boolean(e.sent)])).toEqual([
      ["a", "m-c1-a", true, false],
      ["b", "m-c1-b", true, false],
      ["lead", thread.id, false, true],
    ]);
    expect(entries[0]!.lastSnippet).toBe("See you Friday");
  });

  it("refuses an audience nobody matches", async () => {
    await expect(
      sendAnnouncement({ chapter, sender, subject: "x", body: "y", recipients: [] }),
    ).rejects.toThrow();
  });
});

describe("sendMemberMessage", () => {
  it("starts the member's conversation with every Facilitator, unread for them", async () => {
    vi.mocked(inbox.getThread).mockResolvedValue(undefined);
    vi.mocked(inbox.addMessage).mockResolvedValue({
      sentAt: "2026-10-17T00:00:00Z",
    } as InboxMessage);
    vi.mocked(membership.listLeaders).mockResolvedValue([member("lead", "leader")]);
    await sendMemberMessage({
      chapter,
      memberId: "a",
      memberName: "Ann",
      sender: { userId: "a", name: "Ann", profilePictureUrl: null, role: "member" },
      body: "A question",
      subject: "Venue",
    });
    expect(vi.mocked(inbox.putThread).mock.calls[0]![0]).toMatchObject({
      id: "m-c1-a",
      subject: "Venue",
    });
    const entries = vi.mocked(inbox.putEntries).mock.calls[0]![0];
    expect(entries.map((e) => [e.userId, e.withName, e.unread])).toEqual([
      ["a", "Montreal", false],
      ["lead", "Ann", true],
    ]);
  });

  it("refuses a group with no Facilitators", async () => {
    vi.mocked(inbox.getThread).mockResolvedValue(undefined);
    vi.mocked(membership.listLeaders).mockResolvedValue([]);
    await expect(
      sendMemberMessage({
        chapter,
        memberId: "a",
        memberName: "Ann",
        sender: { userId: "a", name: "Ann", profilePictureUrl: null, role: "member" },
        body: "Hi",
      }),
    ).rejects.toThrow("no Facilitators");
  });
});
