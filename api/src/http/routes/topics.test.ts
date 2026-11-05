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
import * as topics from "../../topics/repo.js";
import * as topicCatalog from "../../topic-catalog/repo.js";
import * as flags from "../../flags/repo.js";
import * as topicSuggestions from "../../topic-suggestions/repo.js";
import { handler } from "../handler.js";
import {
  makeEvent,
  asAdmin,
  asMember,
  ALL_FLAGS_OFF,
  resetRouteMocks,
  membershipFixture,
} from "./test-setup.js";

beforeEach(resetRouteMocks);

describe("GET /chapters/{chapterId}/topic", () => {
  it("returns the topic to a non-member with no membership check", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(undefined);
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://x",
      text: "Free Will",
      jumpOffQuestions: "Do you feel free?",
      source: "global",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/topic",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.getMembership).not.toHaveBeenCalled();
    expect(JSON.parse(res.body ?? "{}").jumpOffQuestions).toBe("Do you feel free?");
  });

  it("redacts jumpOffQuestions for a fully anonymous caller (no claims at all)", async () => {
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://x",
      text: "Free Will",
      jumpOffQuestions: "Do you feel free?",
      source: "global",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/topic",
        claims: {},
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    const parsed = JSON.parse(res.body ?? "{}");
    expect(parsed.text).toBe("Free Will");
    expect(parsed.jumpOffQuestions).toBeNull();
  });

  it("returns 404 for a member when no topic has been published or overridden this week", async () => {
    vi.mocked(membership.getMembership).mockResolvedValue(membershipFixture({}));
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/topic",
        claims: asMember,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(404);
  });

  it("allows an Admin with no membership at all", async () => {
    vi.mocked(topics.getEffectiveTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://x",
      text: "Free Will",
      jumpOffQuestions: null,
      source: "global",
    });

    const res = await handler(
      makeEvent({
        routeKey: "GET /chapters/{chapterId}/topic",
        claims: asAdmin,
        pathParameters: { chapterId: "c1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(membership.getMembership).not.toHaveBeenCalled();
  });
});

describe("POST /admin/weekly-topic", () => {
  it("announces to chapters without an override and skips chapters with one", async () => {
    vi.mocked(topics.publishGlobalTopic).mockResolvedValue({
      weekId: "2026-W06",
      imageUrl: "https://x/topic.jpg",
      text: "Free will",
      jumpOffQuestions: null,
      publishedBy: "admin1",
      publishedAt: "2026-02-05T00:00:00.000Z",
    });
    vi.mocked(chapters.listChapters).mockResolvedValue([
      {
        id: "c1",
        name: "A",
        city: "A",
        country: "A",
        lat: 0,
        lng: 0,
        memberCount: 0,
        createdAt: "x",
        status: "active",
      },
      {
        id: "c2",
        name: "B",
        city: "B",
        country: "B",
        lat: 0,
        lng: 0,
        memberCount: 0,
        createdAt: "x",
        status: "active",
      },
    ]);
    vi.mocked(topics.getChapterOverride).mockImplementation(async (chapterId) =>
      chapterId === "c2"
        ? {
            chapterId: "c2",
            weekId: "2026-W06",
            imageUrl: "https://x/override.jpg",
            text: "Override",
            description: null,
            jumpOffQuestions: null,
            setBy: "leader1",
            setAt: "2026-02-05T00:00:00.000Z",
          }
        : undefined,
    );

    const res = await handler(
      makeEvent({
        routeKey: "POST /admin/weekly-topic",
        claims: asAdmin,
        body: { imageUrl: "https://x/topic.jpg", text: "Free will" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(chat.postMessage).toHaveBeenCalledTimes(1);
    expect(chat.postMessage).toHaveBeenCalledWith(
      "c1",
      "admin1",
      "Member",
      null,
      "admin",
      "This week's topic: Free will",
    );
  });

  it("publishes to selected groups only, as their override, without touching the global topic", async () => {
    vi.mocked(chapters.listChapters).mockResolvedValue([
      { id: "c1" } as never,
      { id: "c2" } as never,
      { id: "c3" } as never,
    ]);

    const res = await handler(
      makeEvent({
        routeKey: "POST /admin/weekly-topic",
        claims: asAdmin,
        body: { imageUrl: "https://x/t.jpg", text: "Justice", chapterIds: ["c1", "c3"] },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(topics.publishGlobalTopic).not.toHaveBeenCalled();
    expect(
      vi
        .mocked(topics.setChapterOverride)
        .mock.calls.map((c) => c[0])
        .sort(),
    ).toEqual(["c1", "c3"]);
    expect(
      vi
        .mocked(chat.postMessage)
        .mock.calls.map((c) => c[0])
        .sort(),
    ).toEqual(["c1", "c3"]);
  });

  it("rejects an empty or unknown group selection with 400", async () => {
    vi.mocked(chapters.listChapters).mockResolvedValue([{ id: "c1" } as never]);
    for (const chapterIds of [[], ["nope"]]) {
      const res = await handler(
        makeEvent({
          routeKey: "POST /admin/weekly-topic",
          claims: asAdmin,
          body: { imageUrl: "https://x/t.jpg", text: "x", chapterIds },
        }),
      );
      expect(res.statusCode).toBe(400);
    }
    expect(topics.setChapterOverride).not.toHaveBeenCalled();
  });

  it("rejects a non-Admin with 403", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "POST /admin/weekly-topic",
        claims: asMember,
        body: { text: "x", imageUrl: "https://x/t.jpg" },
      }),
    );
    expect(res.statusCode).toBe(403);
    expect(topics.publishGlobalTopic).not.toHaveBeenCalled();
  });
});

describe("GET /topic-catalog", () => {
  const fiveEntries = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      slug: `topic-${i}`,
      name: `Topic ${i}`,
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
    }));

  beforeEach(() => {
    vi.mocked(topics.listGlobalTopics).mockResolvedValue([]);
  });

  it("returns the full catalog to an Admin", async () => {
    vi.mocked(topicCatalog.listTopics).mockResolvedValue(fiveEntries(8));

    const res = await handler(makeEvent({ routeKey: "GET /topic-catalog", claims: asAdmin }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toHaveLength(8);
    expect(membership.listMemberships).not.toHaveBeenCalled();
  });

  it("returns the full catalog to a Facilitator of any chapter", async () => {
    vi.mocked(topicCatalog.listTopics).mockResolvedValue(fiveEntries(8));
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);

    const res = await handler(makeEvent({ routeKey: "GET /topic-catalog", claims: asMember }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body ?? "[]")).toHaveLength(8);
  });

  it("refuses a plain Member with 403", async () => {
    vi.mocked(topicCatalog.listTopics).mockResolvedValue(fiveEntries(8));
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "member",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);

    const res = await handler(makeEvent({ routeKey: "GET /topic-catalog", claims: asMember }));

    expect(res.statusCode).toBe(403);
  });

  describe("lastFeaturedAt", () => {
    it("is the most recent publishedAt among weekly topics matching by name, case/whitespace-insensitively", async () => {
      vi.mocked(topicCatalog.listTopics).mockResolvedValue([
        { slug: "free-will", name: "  Free Will  " } as never,
        { slug: "ethics", name: "Ethics" } as never,
      ]);
      vi.mocked(topics.listGlobalTopics).mockResolvedValue([
        { weekId: "2026-W01", text: "free will", publishedAt: "2026-01-04T00:00:00.000Z" } as never,
        { weekId: "2026-W10", text: "Free Will", publishedAt: "2026-03-08T00:00:00.000Z" } as never,
      ]);

      const res = await handler(makeEvent({ routeKey: "GET /topic-catalog", claims: asAdmin }));

      const body = JSON.parse(res.body ?? "[]");
      expect(body.find((e: { slug: string }) => e.slug === "free-will").lastFeaturedAt).toBe(
        "2026-03-08T00:00:00.000Z",
      );
      expect(body.find((e: { slug: string }) => e.slug === "ethics").lastFeaturedAt).toBeNull();
    });
  });
});

describe("POST /topic-catalog", () => {
  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asMember,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(topicCatalog.createTopic).not.toHaveBeenCalled();
  });

  it("creates the entry for a Facilitator (a Leader of any chapter), not just an Admin", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);
    vi.mocked(topicCatalog.createTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asMember,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(topicCatalog.createTopic).toHaveBeenCalledWith("Free Will", null, null, null, null);
  });

  it("creates the entry and records an audit entry for an Admin", async () => {
    vi.mocked(topicCatalog.createTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asAdmin,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(audit.record).toHaveBeenCalledWith("admin1", "topic-catalog.create", "free-will");
    expect(topicCatalog.createTopic).toHaveBeenCalledWith("Free Will", null, null, null, null);
  });

  it("passes imageUrl, jumpOffQuestions, and their Spanish/French translations through when given", async () => {
    vi.mocked(topicCatalog.createTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: "https://x/free-will.jpg",
      jumpOffQuestions: "Do you feel free?",
      jumpOffQuestionsEs: "¿Te sientes libre?",
      jumpOffQuestionsFr: "Te sens-tu libre?",
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asAdmin,
        body: {
          name: "Free Will",
          imageUrl: "https://x/free-will.jpg",
          jumpOffQuestions: "Do you feel free?",
          jumpOffQuestionsEs: "¿Te sientes libre?",
          jumpOffQuestionsFr: "Te sens-tu libre?",
        },
      }),
    );

    expect(topicCatalog.createTopic).toHaveBeenCalledWith(
      "Free Will",
      "https://x/free-will.jpg",
      "Do you feel free?",
      "¿Te sientes libre?",
      "Te sens-tu libre?",
    );
  });

  it("maps a repo validation error to 400, not 500", async () => {
    vi.mocked(topicCatalog.createTopic).mockRejectedValue(
      new Error("must contain at least one letter"),
    );

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-catalog",
        claims: asAdmin,
        body: { name: "&&&" },
      }),
    );

    expect(res.statusCode).toBe(400);
  });
});

describe("PUT /topic-catalog/{slug}", () => {
  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    const res = await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asMember,
        pathParameters: { slug: "free-will" },
        body: { jumpOffQuestions: "New questions" },
      }),
    );

    expect(res.statusCode).toBe(403);
    expect(topicCatalog.updateTopic).not.toHaveBeenCalled();
  });

  it("updates for a Facilitator (a Leader of any chapter), not just an Admin", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([
      {
        chapterId: "c1",
        userId: "member1",
        role: "leader",
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: "x",
      },
    ]);
    vi.mocked(topicCatalog.updateTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: "New questions",
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asMember,
        pathParameters: { slug: "free-will" },
        body: { jumpOffQuestions: "New questions" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(topicCatalog.updateTopic).toHaveBeenCalledWith("free-will", {
      jumpOffQuestions: "New questions",
    });
  });

  it("updates only the given fields for an Admin", async () => {
    vi.mocked(topicCatalog.updateTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asAdmin,
        pathParameters: { slug: "free-will" },
        body: { jumpOffQuestions: "New questions" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(topicCatalog.updateTopic).toHaveBeenCalledWith("free-will", {
      jumpOffQuestions: "New questions",
    });
    expect(audit.record).toHaveBeenCalledWith("admin1", "topic-catalog.update", "free-will");
  });

  it("passes jumpOffQuestionsEs/Fr through as their own edit fields", async () => {
    vi.mocked(topicCatalog.updateTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: "¿Te sientes libre?",
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asAdmin,
        pathParameters: { slug: "free-will" },
        body: { jumpOffQuestionsEs: "¿Te sientes libre?" },
      }),
    );

    expect(topicCatalog.updateTopic).toHaveBeenCalledWith("free-will", {
      jumpOffQuestionsEs: "¿Te sientes libre?",
    });
  });

  it("maps a repo not-found error to 404", async () => {
    vi.mocked(topicCatalog.updateTopic).mockRejectedValue(new Error("Topic missing not found"));

    const res = await handler(
      makeEvent({
        routeKey: "PUT /topic-catalog/{slug}",
        claims: asAdmin,
        pathParameters: { slug: "missing" },
        body: { jumpOffQuestions: "x" },
      }),
    );

    expect(res.statusCode).toBe(404);
  });
});

describe("GET /topic-catalog/photo-upload-url", () => {
  // Only the auth gate is tested here, matching every other photo-upload-
  // url route in this file - actually presigning (media/presign.ts) needs
  // real AWS credentials to compute a SigV4 signature, which this test
  // environment doesn't have.
  it("rejects a plain Member with 403", async () => {
    vi.mocked(membership.listMemberships).mockResolvedValue([]);

    const res = await handler(
      makeEvent({ routeKey: "GET /topic-catalog/photo-upload-url", claims: asMember }),
    );
    expect(res.statusCode).toBe(403);
  });
});

describe("POST /topic-suggestions", () => {
  it("returns 404 when the topicSuggestions flag is off", async () => {
    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-suggestions",
        claims: asMember,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(404);
    expect(topicSuggestions.createSuggestion).not.toHaveBeenCalled();
  });

  it("creates a suggestion attributed to the caller when the flag is on", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });
    vi.mocked(topicSuggestions.createSuggestion).mockResolvedValue({
      id: "s1",
      name: "Free Will",
      jumpOffQuestions: null,
      suggestedBy: "member1",
      suggestedByName: "Member",
      status: "pending",
      approvedSlug: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      decidedAt: null,
      decidedBy: null,
    });

    const res = await handler(
      makeEvent({
        routeKey: "POST /topic-suggestions",
        claims: asMember,
        body: { name: "Free Will" },
      }),
    );

    expect(res.statusCode).toBe(201);
    expect(topicSuggestions.createSuggestion).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Free Will", suggestedBy: "member1" }),
    );
  });
});

describe("GET /admin/topic-suggestions", () => {
  it("rejects a non-Admin with 403", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });

    const res = await handler(
      makeEvent({ routeKey: "GET /admin/topic-suggestions", claims: asMember }),
    );

    expect(res.statusCode).toBe(403);
  });

  it("returns 404 when the flag is off, even for an Admin", async () => {
    const res = await handler(
      makeEvent({ routeKey: "GET /admin/topic-suggestions", claims: asAdmin }),
    );

    expect(res.statusCode).toBe(404);
  });
});

describe("PUT /admin/topic-suggestions/{id}/approve", () => {
  it("creates a topic-catalog entry and marks the suggestion approved", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });
    vi.mocked(topicSuggestions.getSuggestion).mockResolvedValue({
      id: "s1",
      name: "Free Will",
      jumpOffQuestions: null,
      suggestedBy: "member1",
      suggestedByName: "Member",
      status: "pending",
      approvedSlug: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      decidedAt: null,
      decidedBy: null,
    });
    vi.mocked(topicCatalog.createTopic).mockResolvedValue({
      slug: "free-will",
      name: "Free Will",
      imageUrl: null,
      jumpOffQuestions: null,
      jumpOffQuestionsEs: null,
      jumpOffQuestionsFr: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    vi.mocked(topicSuggestions.decideSuggestion).mockResolvedValue({
      id: "s1",
      name: "Free Will",
      jumpOffQuestions: null,
      suggestedBy: "member1",
      suggestedByName: "Member",
      status: "approved",
      approvedSlug: "free-will",
      createdAt: "2026-01-01T00:00:00.000Z",
      decidedAt: "2026-01-02T00:00:00.000Z",
      decidedBy: "admin1",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/topic-suggestions/{id}/approve",
        claims: asAdmin,
        pathParameters: { id: "s1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(topicCatalog.createTopic).toHaveBeenCalledWith("Free Will", null, null);
    expect(topicSuggestions.decideSuggestion).toHaveBeenCalledWith(
      "s1",
      "approved",
      "admin1",
      "free-will",
    );
    expect(audit.record).toHaveBeenCalledWith("admin1", "topic-suggestion.approve", "s1");
  });

  it("returns 404 when the suggestion doesn't exist", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });
    vi.mocked(topicSuggestions.getSuggestion).mockResolvedValue(undefined);

    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/topic-suggestions/{id}/approve",
        claims: asAdmin,
        pathParameters: { id: "nope" },
      }),
    );

    expect(res.statusCode).toBe(404);
    expect(topicCatalog.createTopic).not.toHaveBeenCalled();
  });
});

describe("PUT /admin/topic-suggestions/{id}/reject", () => {
  it("marks the suggestion rejected", async () => {
    vi.mocked(flags.getFlags).mockResolvedValue({ ...ALL_FLAGS_OFF, topicSuggestions: true });
    vi.mocked(topicSuggestions.decideSuggestion).mockResolvedValue({
      id: "s1",
      name: "Free Will",
      jumpOffQuestions: null,
      suggestedBy: "member1",
      suggestedByName: "Member",
      status: "rejected",
      approvedSlug: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      decidedAt: "2026-01-02T00:00:00.000Z",
      decidedBy: "admin1",
    });

    const res = await handler(
      makeEvent({
        routeKey: "PUT /admin/topic-suggestions/{id}/reject",
        claims: asAdmin,
        pathParameters: { id: "s1" },
      }),
    );

    expect(res.statusCode).toBe(200);
    expect(topicSuggestions.decideSuggestion).toHaveBeenCalledWith("s1", "rejected", "admin1");
  });
});
