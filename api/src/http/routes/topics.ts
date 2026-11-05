// Weekly topics, the topic catalog and topic suggestions.

import * as chapters from "../../chapters/repo.js";
import * as chat from "../../chat/repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as topics from "../../topics/repo.js";
import { topicWeekId } from "../../topics/week.js";
import * as topicCatalog from "../../topic-catalog/repo.js";
import { createUploadUrl } from "../../media/presign.js";
import * as topicSuggestions from "../../topic-suggestions/repo.js";
import { HttpError, json } from "../respond.js";
import {
  requireAdmin,
  requireFacilitatorOrAdmin,
  requireFeature,
  toHttpError,
  type RouteTable,
  parseBody,
} from "./common.js";
import { z } from "zod";
import { httpUrl, nonEmpty, text } from "./validate.js";

const weeklyTopicSchema = z.object({
  imageUrl: httpUrl,
  text: nonEmpty.max(500),
  jumpOffQuestions: text(5000).nullish(),
  // Present = "Select groups": publish to just these, as their override.
  chapterIds: z.array(nonEmpty).min(1, "must name at least one group").optional(),
});

const newCatalogEntrySchema = z.object({
  name: nonEmpty.max(200),
  imageUrl: httpUrl.nullish(),
  jumpOffQuestions: text(5000).nullish(),
  jumpOffQuestionsEs: text(5000).nullish(),
  jumpOffQuestionsFr: text(5000).nullish(),
});

const catalogEntryEditsSchema = z.object({
  name: nonEmpty.max(200).optional(),
  imageUrl: httpUrl.nullable().optional(),
  jumpOffQuestions: text(5000).nullable().optional(),
  jumpOffQuestionsEs: text(5000).nullable().optional(),
  jumpOffQuestionsFr: text(5000).nullable().optional(),
});

export const routes: RouteTable = {
  "POST /admin/weekly-topic": async ({ event, claims, userId, userName, myProfilePictureUrl }) => {
    requireAdmin(claims);
    const b = parseBody(event, weeklyTopicSchema);
    const weekId = topicWeekId();
    const { imageUrl, text } = b;
    const jumpOffQuestions = b.jumpOffQuestions ?? null;
    const allChapters = await chapters.listChapters();
    const announce = (chapterId: string) =>
      chat.postMessage(
        chapterId,
        userId,
        userName,
        myProfilePictureUrl,
        "admin",
        `This week's topic: ${text}`,
      );

    // "Select groups" (AdminWeeklyTopic.tsx): the topic goes only to
    // these groups, as their override for this week - so a different
    // topic can run elsewhere the same week (the global one, or another
    // selected-groups publish).
    if (b.chapterIds !== undefined) {
      const chapterIds = [...new Set(b.chapterIds)];
      const known = new Set(allChapters.map((c) => c.id));
      const unknown = chapterIds.filter((id) => !known.has(id));
      if (unknown.length > 0) throw new HttpError(400, `Unknown group: ${unknown.join(", ")}`);
      await Promise.all(
        chapterIds.map(async (chapterId) => {
          await topics.setChapterOverride(
            chapterId,
            weekId,
            imageUrl,
            text,
            userId,
            jumpOffQuestions,
          );
          await announce(chapterId);
          await audit.record(userId, "topic.publish", `${weekId} ${chapterId}`);
        }),
      );
      return json(201, { weekId, imageUrl, text, jumpOffQuestions, chapterIds });
    }

    const topic = await topics.publishGlobalTopic(weekId, imageUrl, text, userId, jumpOffQuestions);
    // Announce to every chapter that doesn't already have its own topic
    // for this week (a selected-groups publish above) - that takes
    // precedence, so their chat already got its own announcement.
    await Promise.all(
      allChapters.map(async (c) => {
        const override = await topics.getChapterOverride(c.id, weekId);
        if (override) return;
        await announce(c.id);
      }),
    );
    await audit.record(userId, "topic.publish", weekId);
    return json(201, topic);
  },

  "GET /admin/weekly-topic/photo-upload-url": async ({ claims, q }) => {
    requireAdmin(claims);
    const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
    return json(200, await createUploadUrl("topics/global", contentType));
  },

  "GET /chapters/{chapterId}/topic": async ({ userId, p }) => {
    // No requireMember - same signed-in-or-not preview tier as the
    // meetings list/recurrence rule above. jumpOffQuestions is the one
    // field held back from a fully anonymous caller (infra/lib/
    // constructs/api.ts's publicRoutes) - everything else (text,
    // image) is what the pasted "browse while logged
    // out" spec calls out as visible.
    const topic = await topics.getEffectiveTopic(p.chapterId!, topicWeekId());
    if (!topic) throw new HttpError(404, "No topic published yet this week");
    return json(200, userId ? topic : { ...topic, jumpOffQuestions: null });
  },

  "GET /topic-catalog": async ({ claims, userId }) => {
    // Admins and Facilitators (a Leader of any chapter) only - a plain
    // Member doesn't browse Topics at all. A meeting's own topic details
    // reach them through GET .../meetings/{date}'s topicDetail instead.
    await requireFacilitatorOrAdmin(claims, userId);
    const [entries, globalTopics] = await Promise.all([
      topicCatalog.listTopics(),
      topics.listGlobalTopics(),
    ]);
    // Each entry's most recent publishedAt among weekly topics whose
    // text matches its name - same by-name match handler.ts already
    // uses to resolve a meeting's own topic against the catalog, since
    // WeeklyTopic only snapshots the text, not a catalog slug.
    const lastFeaturedByName = new Map<string, string>();
    for (const w of globalTopics) {
      const key = w.text.trim().toLowerCase();
      const existing = lastFeaturedByName.get(key);
      if (!existing || w.publishedAt > existing) lastFeaturedByName.set(key, w.publishedAt);
    }
    return json(
      200,
      entries.map((e) => ({
        ...e,
        lastFeaturedAt: lastFeaturedByName.get(e.name.trim().toLowerCase()) ?? null,
      })),
    );
  },

  "POST /topic-catalog": async ({ event, claims, userId }) => {
    await requireFacilitatorOrAdmin(claims, userId);
    const b = parseBody(event, newCatalogEntrySchema);
    const entry = await toHttpError(
      () =>
        topicCatalog.createTopic(
          b.name,
          b.imageUrl ?? null,
          b.jumpOffQuestions ?? null,
          b.jumpOffQuestionsEs ?? null,
          b.jumpOffQuestionsFr ?? null,
        ),
      400,
    );
    await audit.record(userId, "topic-catalog.create", entry.slug);
    return json(201, entry);
  },

  "PUT /topic-catalog/{slug}": async ({ event, claims, userId, p }) => {
    await requireFacilitatorOrAdmin(claims, userId);
    const b = parseBody(event, catalogEntryEditsSchema);
    const edits = {
      ...(b.name !== undefined ? { name: b.name } : {}),
      ...(b.imageUrl !== undefined ? { imageUrl: b.imageUrl } : {}),
      ...(b.jumpOffQuestions !== undefined ? { jumpOffQuestions: b.jumpOffQuestions } : {}),
      ...(b.jumpOffQuestionsEs !== undefined ? { jumpOffQuestionsEs: b.jumpOffQuestionsEs } : {}),
      ...(b.jumpOffQuestionsFr !== undefined ? { jumpOffQuestionsFr: b.jumpOffQuestionsFr } : {}),
    };
    const entry = await toHttpError(() => topicCatalog.updateTopic(p.slug!, edits), 404);
    await audit.record(userId, "topic-catalog.update", entry.slug);
    return json(200, entry);
  },

  "POST /topic-suggestions": async ({ event, userId, userName }) => {
    await requireFeature("topicSuggestions");
    const b = parseBody(
      event,
      z.object({ name: nonEmpty.max(200), jumpOffQuestions: text(5000).nullish() }),
    );
    const suggestion = await topicSuggestions.createSuggestion({
      name: b.name,
      jumpOffQuestions: b.jumpOffQuestions ?? null,
      suggestedBy: userId,
      suggestedByName: userName,
    });
    await audit.recordActivity(userId, "topic-suggestion.create", suggestion.id);
    return json(201, suggestion);
  },

  "GET /admin/topic-suggestions": async ({ claims }) => {
    requireAdmin(claims);
    await requireFeature("topicSuggestions");
    return json(200, await topicSuggestions.listSuggestions());
  },

  "PUT /admin/topic-suggestions/{id}/approve": async ({ claims, userId, p }) => {
    requireAdmin(claims);
    await requireFeature("topicSuggestions");
    const suggestion = await toHttpError(async () => {
      const found = await topicSuggestions.getSuggestion(p.id!);
      if (!found) throw new HttpError(404, "Suggestion not found");
      if (found.status !== "pending") throw new HttpError(400, "Already decided");
      const entry = await topicCatalog.createTopic(found.name, null, found.jumpOffQuestions);
      return topicSuggestions.decideSuggestion(p.id!, "approved", userId, entry.slug);
    }, 400);
    await audit.record(userId, "topic-suggestion.approve", p.id!);
    return json(200, suggestion);
  },

  "PUT /admin/topic-suggestions/{id}/reject": async ({ claims, userId, p }) => {
    requireAdmin(claims);
    await requireFeature("topicSuggestions");
    const suggestion = await toHttpError(
      () => topicSuggestions.decideSuggestion(p.id!, "rejected", userId),
      404,
    );
    await audit.record(userId, "topic-suggestion.reject", p.id!);
    return json(200, suggestion);
  },

  "GET /topic-catalog/photo-upload-url": async ({ claims, userId, q }) => {
    await requireFacilitatorOrAdmin(claims, userId);
    const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
    return json(200, await createUploadUrl("topic-catalog", contentType));
  },
};
