import { beforeEach, describe, expect, it, vi } from "vitest";
import * as chaptersRepo from "../chapters/repo.js";
import * as membershipRepo from "../chapters/membership-repo.js";
import * as meetingsRepo from "../meetings/repo.js";
import * as notificationsRepo from "../notifications/repo.js";
import { sendMeetingReminders } from "./send-meeting-reminders.js";
import type { Chapter, ChapterSummary, Membership, MeetingOrVirtual, Rsvp } from "../types.js";

// Monday 2026-09-21, 9 AM in Vancouver.
const NOW = new Date("2026-09-21T16:00:00.000Z");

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
  it("on Monday morning, notifies a member who hasn't RSVP'd to a meeting this week", async () => {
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

  it("on Monday, covers meetings through Sunday, not next Monday", async () => {
    vi.spyOn(chaptersRepo, "listChapters").mockResolvedValue([chapter()]);
    vi.spyOn(membershipRepo, "listMembers").mockResolvedValue([member()]);
    vi.spyOn(meetingsRepo, "listUpcomingMeetings").mockResolvedValue([
      meeting({ date: "2026-09-27" }),
      meeting({ date: "2026-09-28" }),
    ]);
    vi.spyOn(meetingsRepo, "getRsvp").mockResolvedValue(undefined);
    const create = vi
      .spyOn(notificationsRepo, "createNotification")
      .mockResolvedValue({} as Awaited<ReturnType<typeof notificationsRepo.createNotification>>);

    const sent = await sendMeetingReminders(NOW);

    expect(sent).toBe(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyId: "meeting-reminder-c1-2026-09-27" }),
    );
  });

  function setup(meetings: MeetingOrVirtual[]) {
    vi.spyOn(chaptersRepo, "listChapters").mockResolvedValue([chapter()]);
    vi.spyOn(membershipRepo, "listMembers").mockResolvedValue([member()]);
    vi.spyOn(meetingsRepo, "listUpcomingMeetings").mockResolvedValue(meetings);
    vi.spyOn(meetingsRepo, "getRsvp").mockResolvedValue(undefined);
    return vi
      .spyOn(notificationsRepo, "createNotification")
      .mockResolvedValue({} as Awaited<ReturnType<typeof notificationsRepo.createNotification>>);
  }

  it("sends only 'meeting today' on the meeting's own morning", async () => {
    const create = setup([meeting({ date: "2026-09-24" })]);

    // Thursday 2026-09-24, 8:30 AM in Vancouver.
    const sent = await sendMeetingReminders(new Date("2026-09-24T15:30:00.000Z"));

    expect(sent).toBe(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "meeting_today",
        title: "Vancouver is meeting today.",
        idempotencyId: "meeting-today-c1-2026-09-24",
      }),
    );
  });

  it("sends a Monday meeting only the 'today' reminder", async () => {
    const create = setup([meeting({ date: "2026-09-21" })]);

    const sent = await sendMeetingReminders(NOW);

    expect(sent).toBe(1);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ type: "meeting_today" }));
  });

  it("sends no weekly reminder on other days", async () => {
    const create = setup([meeting({ date: "2026-09-26" })]);

    // Tuesday 2026-09-22, 9 AM in Vancouver.
    const sent = await sendMeetingReminders(new Date("2026-09-22T16:00:00.000Z"));

    expect(sent).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });

  it("waits for the group's local morning", async () => {
    const create = setup([meeting({ date: "2026-09-24" })]);

    // Monday 2026-09-21, 7 AM in Vancouver.
    const sent = await sendMeetingReminders(new Date("2026-09-21T14:00:00.000Z"));

    expect(sent).toBe(0);
    expect(create).not.toHaveBeenCalled();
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
