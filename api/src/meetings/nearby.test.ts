import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../chapters/repo.js");
vi.mock("../topics/repo.js");
vi.mock("./repo.js");

import * as chapters from "../chapters/repo.js";
import * as topics from "../topics/repo.js";
import * as meetings from "./repo.js";
import { listNearbyMeetings } from "./nearby.js";
import type { Chapter, ChapterSummary, EffectiveTopic, MeetingOrVirtual } from "../types.js";

function chapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: "home",
    name: "Hamilton",
    city: "Hamilton",
    stateProvince: "ON",
    country: "Canada",
    language: "English",
    timezone: "America/Toronto",
    logoUrl: null,
    groupPhotoUrl: null,
    lat: 43.25,
    lng: -79.87,
    mode: "chat",
    createdAt: "2026-01-01T00:00:00.000Z",
    memberCount: 5,
    status: "active",
    defaultMeetingAddress: null,
    meetingInstructions: null,
    description: null,
    donationUrl: null,
    ...overrides,
  } as Chapter;
}

function summary(overrides: Partial<ChapterSummary> = {}): ChapterSummary {
  return {
    id: "c2",
    name: "Toronto",
    city: "Toronto",
    country: "Canada",
    lat: 43.65,
    lng: -79.38,
    memberCount: 10,
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "active",
    distanceKm: 60,
    ...overrides,
  };
}

function meeting(overrides: Partial<MeetingOrVirtual> = {}): MeetingOrVirtual {
  return {
    chapterId: "c2",
    date: "2026-10-01",
    time: "18:30",
    address: "123 Main St",
    instructions: null,
    source: "recurring",
    materialized: false,
    status: "scheduled",
    ...overrides,
  } as MeetingOrVirtual;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(meetings.countRsvps).mockResolvedValue(0);
  vi.mocked(topics.getEffectiveTopic).mockResolvedValue(undefined);
});

describe("listNearbyMeetings", () => {
  it("returns [] when the reference chapter doesn't exist", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(undefined);
    expect(await listNearbyMeetings("missing")).toEqual([]);
    expect(chapters.listChapters).not.toHaveBeenCalled();
  });

  it("uses the given origin instead of the reference chapter's own coordinates", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter({ lat: 43.25, lng: -79.87 }));
    vi.mocked(chapters.listChapters).mockResolvedValue([summary()]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting()]);

    await listNearbyMeetings("home", { lat: 51.05, lng: -114.07 });

    expect(chapters.listChapters).toHaveBeenCalledWith({ lat: 51.05, lng: -114.07 });
  });

  it("excludes the reference chapter itself when searching around it (no location)", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([
      summary({ id: "home", distanceKm: 0 }),
      summary({ id: "c2", distanceKm: 60 }),
    ]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting()]);

    const result = await listNearbyMeetings("home");
    expect(result.map((m) => m.chapterId)).toEqual(["c2"]);
  });

  it("includes the reference chapter when searching around the member's location", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([
      summary({ id: "home", distanceKm: 0 }),
      summary({ id: "c2", distanceKm: 60 }),
    ]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting()]);

    const result = await listNearbyMeetings("home", { lat: 1, lng: 1 });
    expect(result.map((m) => m.chapterId)).toEqual(expect.arrayContaining(["home", "c2"]));
  });

  it("filters out chapters beyond the regional radius", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([
      summary({ id: "near", distanceKm: 50 }),
      summary({ id: "far", distanceKm: 3000 }),
    ]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting()]);

    const result = await listNearbyMeetings("home");
    expect(result.map((m) => m.chapterId)).toEqual(["near"]);
  });

  it("filters out inactive chapters", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([
      summary({ id: "inactive-one", status: "inactive" }),
    ]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting()]);

    expect(await listNearbyMeetings("home")).toEqual([]);
  });

  it("skips a nearby chapter with no upcoming meeting", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([summary()]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([]);

    expect(await listNearbyMeetings("home")).toEqual([]);
  });

  it("only ever takes the soonest meeting per chapter", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([summary()]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([
      meeting({ date: "2026-10-01" }),
      meeting({ date: "2026-10-08" }),
    ]);

    const result = await listNearbyMeetings("home");
    expect(result).toHaveLength(1);
    expect(result[0].date).toBe("2026-10-01");
  });

  it("looks up the effective topic keyed by the meeting's own week, not today", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([summary()]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting({ date: "2026-12-25" })]);
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W52",
      imageUrl: "https://media.example/topic.jpg",
      text: "Stoicism",
      jumpOffQuestions: null,
      source: "global",
    } satisfies EffectiveTopic);

    const result = await listNearbyMeetings("home");
    expect(topics.getEffectiveTopic).toHaveBeenCalledWith("c2", "2026-W52");
    expect(result[0].topicText).toBe("Stoicism");
    expect(result[0].topicImageUrl).toBe("https://media.example/topic.jpg");
  });

  it("returns null topic fields when no topic has been published for that week", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([summary()]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting()]);
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue(undefined);

    const result = await listNearbyMeetings("home");
    expect(result[0].topicText).toBeNull();
    expect(result[0].topicImageUrl).toBeNull();
  });

  it("includes each group's logo and the meeting's address", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(
      chapter({ logoUrl: "https://media.example/logo.png" }),
    );
    vi.mocked(chapters.listChapters).mockResolvedValue([summary()]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([
      meeting({ address: "Food Court" }),
    ]);

    const result = await listNearbyMeetings("home");
    expect(result[0].logoUrl).toBe("https://media.example/logo.png");
    expect(result[0].address).toBe("Food Court");
  });

  it("includes the RSVP count for each meeting", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([summary()]);
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting()]);
    vi.mocked(meetings.countRsvps).mockResolvedValue(7);

    const result = await listNearbyMeetings("home");
    expect(result[0].rsvpCount).toBe(7);
  });

  it("sorts results by date, soonest first", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue([
      summary({ id: "later", distanceKm: 10 }),
      summary({ id: "sooner", distanceKm: 200 }),
    ]);
    vi.mocked(meetings.listUpcomingMeetings).mockImplementation(async (chapterId) =>
      chapterId === "later"
        ? [meeting({ chapterId, date: "2026-10-15" })]
        : [meeting({ chapterId, date: "2026-10-02" })],
    );

    const result = await listNearbyMeetings("home");
    expect(result.map((m) => m.chapterId)).toEqual(["sooner", "later"]);
  });

  it("caps the number of chapters checked at 20, even with more in radius", async () => {
    vi.mocked(chapters.getChapter).mockResolvedValue(chapter());
    vi.mocked(chapters.listChapters).mockResolvedValue(
      Array.from({ length: 25 }, (_, i) => summary({ id: `c${i}`, distanceKm: i })),
    );
    vi.mocked(meetings.listUpcomingMeetings).mockResolvedValue([meeting()]);

    const result = await listNearbyMeetings("home");
    expect(result).toHaveLength(20);
    expect(result.map((m) => m.chapterId)).not.toContain("c20");
    expect(result.map((m) => m.chapterId)).not.toContain("c24");
  });
});
