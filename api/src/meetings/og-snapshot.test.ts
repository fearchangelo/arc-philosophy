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
  });

  it("says the topic comes on Sunday and falls back to the group photo, then the logo", () => {
    const page = meetingOgPage(chapter, meeting, null);

    expect(page.description).toContain("This week's topic is announced on Sunday.");
    expect(page.image).toBe("https://media/group.jpg");
    expect(meetingOgPage({ ...chapter, groupPhotoUrl: null }, meeting, null).image).toBe(
      "https://media/logo.png",
    );
  });

  it("uses the meeting's own image ahead of the group's and the topic's", () => {
    const page = meetingOgPage(
      chapter,
      { ...meeting, imageUrl: "https://media/meeting.jpg" },
      { name: "Free Will", imageUrl: "https://media/free-will.png" },
    );

    expect(page.image).toBe("https://media/meeting.jpg");
  });

  it("prefers the group photo over the topic's image - same priority as MeetingDetail.tsx's hero", () => {
    const page = meetingOgPage(chapter, meeting, {
      name: "Free Will",
      imageUrl: "https://media/free-will.png",
    });

    expect(page.image).toBe("https://media/group.jpg");
  });

  it("falls back to the topic's image only once the group has neither a photo nor a logo", () => {
    const bareChapter = { ...chapter, groupPhotoUrl: null, logoUrl: null };
    const page = meetingOgPage(bareChapter, meeting, {
      name: "Free Will",
      imageUrl: "https://media/free-will.png",
    });

    expect(page.image).toBe("https://media/free-will.png");
  });

  it("writes the preview in the sharer's language, with that language's date and clock", () => {
    const page = meetingOgPage(chapter, meeting, { name: "Livre-arbítrio", imageUrl: null }, "pt");

    expect(page.title).toContain("Practical Philosophy Vancouver · ");
    expect(page.title).toContain("18:30");
    expect(page.title).not.toContain("PM");
    expect(page.description).toBe(
      "Tema: Livre-arbítrio. 📍 Waterfront Centre Food Court. Toque para ver os detalhes e confirmar presença.",
    );
    expect(meetingOgPage(chapter, { ...meeting, status: "canceled" }, null, "de")).toMatchObject({
      description: "Dieses Treffen wurde abgesagt.",
    });
  });

  it("marks a canceled meeting as canceled", () => {
    const page = meetingOgPage(chapter, { ...meeting, status: "canceled" }, null);

    expect(page.title).toBe("Canceled: Practical Philosophy Vancouver · Thu, Oct 8 · 6:30 PM");
    expect(page.description).toBe("This meeting has been canceled.");
  });
});
