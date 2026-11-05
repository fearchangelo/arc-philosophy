// Group chat: the short-polled message list, posting, editing and deleting.

import * as chapters from "../../chapters/repo.js";
import * as chat from "../../chat/repo.js";
import * as audit from "../../admin/audit-repo.js";
import { HttpError, json } from "../respond.js";
import {
  requireLeaderOrAdmin,
  senderRoleFor,
  toHttpError,
  type RouteTable,
  parseBody,
} from "./common.js";
import { z } from "zod";

// How far back each chat poll looks for moderator deletions - comfortably
// longer than the 5s poll interval, so a client that missed a poll or two
// (backgrounded tab, flaky network) still catches up.
export const RECENT_DELETION_WINDOW_MS = 10 * 60 * 1000;

// Length, emptiness and the link rule are chat/repo.ts's (validateText).
const messageSchema = z.object({ text: z.string() });

export const routes: RouteTable = {
  "GET /chapters/{chapterId}/messages": async ({ claims, userId, p, q }) => {
    const { messages, nextCursor } = await chat.listMessagesSince(p.chapterId!, q.since);
    const { role, m } = await senderRoleFor(claims, p.chapterId!, userId);
    const visible = (
      role === "member" && m?.selfMuted
        ? messages.filter((msg) => msg.senderRole !== "member")
        : messages
    ).map(chat.redactDeleted);
    // A poll (`since` set) only returns new messages, so it also hands
    // back, as they are now, the messages edited or deleted in the last
    // few minutes - the client swaps those into what it already has
    // (or drops them, for `removed`). deletedIds is kept for app builds
    // from before edits existed. A first load needs neither: everything
    // there is already current and redacted.
    const changed = q.since
      ? (
          await chat.listRecentChanges(
            p.chapterId!,
            new Date(Date.now() - RECENT_DELETION_WINDOW_MS).toISOString(),
          )
        ).map(chat.redactDeleted)
      : [];
    const deletedIds = changed.filter((msg) => msg.deleted).map((msg) => msg.id);
    return json(200, {
      messages: visible.filter((msg) => !msg.removed),
      nextCursor,
      changed,
      deletedIds,
    });
  },

  "DELETE /chapters/{chapterId}/messages/{messageId}": async ({ claims, userId, p }) => {
    // Your own message: gone for everyone. Someone else's: Facilitator/
    // Admin only, and it shows as "deleted by a moderator".
    const message = await chat.getMessage(p.chapterId!, p.messageId!);
    if (!message || message.deletedAt) throw new HttpError(404, "Message not found");
    const byAuthor = message.senderId === userId;
    if (!byAuthor) await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    await toHttpError(() => chat.deleteMessage(p.chapterId!, p.messageId!, userId, byAuthor), 404);
    if (!byAuthor) {
      await audit.record(userId, "message.delete", `${p.chapterId}:${p.messageId}`);
    }
    return json(204, {});
  },

  "PUT /chapters/{chapterId}/messages/{messageId}": async ({ event, claims, userId, p }) => {
    await senderRoleFor(claims, p.chapterId!, userId);
    const message = await toHttpError(
      () =>
        chat.editMessage(p.chapterId!, p.messageId!, userId, parseBody(event, messageSchema).text),
      400,
    );
    return json(200, chat.redactDeleted(message));
  },

  "POST /chapters/{chapterId}/messages": async ({
    event,
    claims,
    userId,
    userName,
    myProfilePictureUrl,
    p,
  }) => {
    const chapterId = p.chapterId!;
    const { role, m } = await senderRoleFor(claims, chapterId, userId);
    if (role !== "admin") {
      if (m?.mutedByLeader) throw new HttpError(403, "You have been muted");
      const chapter = await chapters.getChapter(chapterId);
      if (chapter?.mode === "announcement-only" && role !== "leader") {
        throw new HttpError(403, "This chapter is announcement-only");
      }
    }
    const message = await toHttpError(
      () =>
        chat.postMessage(
          chapterId,
          userId,
          userName,
          myProfilePictureUrl,
          role,
          parseBody(event, messageSchema).text,
        ),
      400,
    );
    return json(201, message);
  },
};
