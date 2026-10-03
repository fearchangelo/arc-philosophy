import { describe, expect, it } from "vitest";
import { meetingOgPage } from "./og-snapshot.js";

const chapter = {
  name: "Practical Philosophy Vancouver",
  logoUrl: "https://media/logo.png",
  groupPhotoUrl: "https://media/group.jpg",
};
const meeting = {
  date: "2026-10-08",
  time: "18:30",
  address: "Waterfront Centre Food Court",
  status: "scheduled" as const,
};

describe("meetingOgPage", () => {
  it("titles the preview with group, date and time, and describes topic and place", () => {
    const page = meetingOgPage(chapter, meeting, {
      name: "Free Will",
      imageUrl: "https://media/free-will.png",
    });

    expect(page.title).toBe("Practical Philosophy Vancouver · Thu, Oct 8 · 6:30 PM");
    expect(page.description).toBe(
      "Topic: Free Will. 📍 Waterfront Centre Food Court. Tap to see details and RSVP.",
    );
    expect(page.image).toBe("https://media/free-will.png");
  });

  it("says the topic comes on Sunday and falls back to the group photo, then the logo", () => {
    const page = meetingOgPage(chapter, meeting, null);

    expect(page.description).toContain("This week's topic is announced on Sunday.");
    expect(page.image).toBe("https://media/group.jpg");
    expect(meetingOgPage({ ...chapter, groupPhotoUrl: null }, meeting, null).image).toBe(
      "https://media/logo.png",
    );
  });

  it("marks a canceled meeting as canceled", () => {
    const page = meetingOgPage(chapter, { ...meeting, status: "canceled" }, null);

    expect(page.title).toBe("Canceled: Practical Philosophy Vancouver · Thu, Oct 8 · 6:30 PM");
    expect(page.description).toBe("This meeting has been canceled.");
  });
});
