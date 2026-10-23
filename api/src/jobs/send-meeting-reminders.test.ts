import { beforeEach, describe, expect, it, vi } from "vitest";
import * as chaptersRepo from "../chapters/repo.js";
import * as membershipRepo from "../chapters/membership-repo.js";
import * as meetingsRepo from "../meetings/repo.js";
import * as notificationsRepo from "../notifications/repo.js";
import { sendMeetingReminders } from "./send-meeting-reminders.js";
import type { Chapter, ChapterSummary, Membership, MeetingOrVirtual, Rsvp } from "../types.js";

const NOW = new Date("2026-09-22T09:00:00.000Z");

function chapter(overrides: Partial<ChapterSummary> = {}): ChapterSummary {
  return {
    id: "c1",
    name: "Vancouver",
    city: "Vancouver",
    country: "Canada",
    lat: 0,
    lng: 0,
    memberCount: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "active",
    ...overrides,
  };
}

// listUpcomingMeetings needs the real Chapter record for its timezone -
// listChapters alone only returns the denormalized ChapterSummary (no
// timezone on it), so sendMeetingReminders looks each one up.
function fullChapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: "c1",
    name: "Vancouver",
    city: "Vancouver",
    stateProvince: null,
    country: "Canada",
    language: "en",
    timezone: "America/Vancouver",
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

function meeting(overrides: Partial<MeetingOrVirtual> = {}): MeetingOrVirtual {
  return {
    chapterId: "c1",
    date: "2026-09-24",
    time: "19:00",
    address: "123 Main St",
    instructions: null,
    source: "recurring",
    materialized: false,
    ...overrides,
  } as MeetingOrVirtual;
}

function member(overrides: Partial<Membership> = {}): Membership {
  return {
    chapterId: "c1",
    userId: "u1",
    role: "member",
    joinedAt: "2026-01-01T00:00:00.000Z",
    mutedByLeader: false,
    selfMuted: false,
    meetingsAttended: 0,
    ...overrides,
  } as Membership;
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(chaptersRepo, "getChapter").mockResolvedValue(fullChapter());
});

describe("sendMeetingReminders", () => {
  it("notifies a member who hasn't RSVP'd to a meeting within the next 7 days", async () => {
    vi.spyOn(chaptersRepo, "listChapters").mockResolvedValue([chapter()]);
    vi.spyOn(membershipRepo, "listMembers").mockResolvedValue([member()]);
    vi.spyOn(meetingsRepo, "listUpcomingMeetings").mockResolvedValue([meeting()]);
    vi.spyOn(meetingsRepo, "getRsvp").mockResolvedValue(undefined);
    const create = vi
      .spyOn(notificationsRepo, "createNotification")
      .mockResolvedValue({} as Awaited<ReturnType<typeof notificationsRepo.createNotification>>);

    const sent = await sendMeetingReminders(NOW);

    expect(sent).toBe(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        type: "meeting_reminder",
        link: "/chapters/c1/meetings/2026-09-24",
        idempotencyId: "meeting-reminder-c1-2026-09-24",
      }),
    );
  });

  it("skips a member who already RSVP'd", async () => {
    vi.spyOn(chaptersRepo, "listChapters").mockResolvedValue([chapter()]);
    vi.spyOn(membershipRepo, "listMembers").mockResolvedValue([member()]);
    vi.spyOn(meetingsRepo, "listUpcomingMeetings").mockResolvedValue([meeting()]);
    vi.spyOn(meetingsRepo, "getRsvp").mockResolvedValue({} as Rsvp);
    const create = vi.spyOn(notificationsRepo, "createNotification");

    const sent = await sendMeetingReminders(NOW);

    expect(sent).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });

  it("skips a meeting more than 7 days out", async () => {
    vi.spyOn(chaptersRepo, "listChapters").mockResolvedValue([chapter()]);
    vi.spyOn(membershipRepo, "listMembers").mockResolvedValue([member()]);
    vi.spyOn(meetingsRepo, "listUpcomingMeetings").mockResolvedValue([
      meeting({ date: "2026-10-15" }),
    ]);
    vi.spyOn(meetingsRepo, "getRsvp").mockResolvedValue(undefined);
    const create = vi.spyOn(notificationsRepo, "createNotification");

    const sent = await sendMeetingReminders(NOW);

    expect(sent).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });

  it("waits until a meeting is 6 days out, not a week from today", async () => {
    vi.spyOn(chaptersRepo, "listChapters").mockResolvedValue([chapter()]);
    vi.spyOn(membershipRepo, "listMembers").mockResolvedValue([member()]);
    vi.spyOn(meetingsRepo, "listUpcomingMeetings").mockResolvedValue([
      meeting({ date: "2026-09-28" }),
      meeting({ date: "2026-09-29" }),
    ]);
    vi.spyOn(meetingsRepo, "getRsvp").mockResolvedValue(undefined);
    const create = vi
      .spyOn(notificationsRepo, "createNotification")
      .mockResolvedValue({} as Awaited<ReturnType<typeof notificationsRepo.createNotification>>);

    const sent = await sendMeetingReminders(NOW);

    expect(sent).toBe(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyId: "meeting-reminder-c1-2026-09-28" }),
    );
  });

  it("skips an inactive chapter entirely", async () => {
    vi.spyOn(chaptersRepo, "listChapters").mockResolvedValue([chapter({ status: "inactive" })]);
    const listMembers = vi.spyOn(membershipRepo, "listMembers");

    const sent = await sendMeetingReminders(NOW);

    expect(sent).toBe(0);
    expect(listMembers).not.toHaveBeenCalled();
  });

  it("doesn't count a skipped repeat (idempotent no-op) as sent", async () => {
    vi.spyOn(chaptersRepo, "listChapters").mockResolvedValue([chapter()]);
    vi.spyOn(membershipRepo, "listMembers").mockResolvedValue([member()]);
    vi.spyOn(meetingsRepo, "listUpcomingMeetings").mockResolvedValue([meeting()]);
    vi.spyOn(meetingsRepo, "getRsvp").mockResolvedValue(undefined);
    vi.spyOn(notificationsRepo, "createNotification").mockResolvedValue(null);

    const sent = await sendMeetingReminders(NOW);

    expect(sent).toBe(0);
  });
});
