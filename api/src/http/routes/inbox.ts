// The inbox: Member <-> Facilitator conversations and Facilitator/Admin announcements.

import { isAdmin } from "../../lib/authz.js";
import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as inbox from "../../inbox/repo.js";
import * as inboxSend from "../../inbox/send.js";
import { HttpError, json } from "../respond.js";
import { type SenderRole } from "../../types.js";
import { parseBody, requireLeaderOrAdmin, toHttpError, type RouteTable } from "./common.js";
import { z } from "zod";

// Edit (body) or delete (null) one of the caller's own messages. An
// announcement's original reaches every copy in the recipients'
// conversations (same message id - inbox/send.ts's sendAnnouncement).
async function changeOwnMessage(
  userId: string,
  threadId: string,
  messageId: string,
  body: string | null,
): Promise<void> {
  const thread = await inbox.getThread(threadId);
  const message = thread && (await inbox.getMessage(thread.id, messageId));
  if (!thread || !message) throw new HttpError(404, "Message not found");
  if (message.senderId !== userId) {
    throw new HttpError(403, "You can only change your own messages");
  }
  if (message.deleted) throw new HttpError(400, "That message was deleted");
  const copies =
    thread.kind === "announcement"
      ? (thread.recipients ?? []).map((r) => ({
          threadId: inbox.memberThreadId(thread.chapterId, r.userId),
          userIds: [r.userId],
        }))
      : [];
  // Whose Inbox rows might show this message's text: in a member's
  // conversation, the member, every Facilitator and the sender.
  const readers =
    thread.kind === "member"
      ? [
          thread.memberId ?? "",
          userId,
          ...(await membership.listLeaders(thread.chapterId)).map((l) => l.userId),
        ].filter(Boolean)
      : [userId];
  for (const target of [{ threadId: thread.id, userIds: readers }, ...copies]) {
    await inbox.changeMessage(target.threadId, messageId, body);
    await inbox.refreshEntrySnippets(target.threadId, target.userIds, message, body);
  }
}

export const routes: RouteTable = {
  // Any signed-in user, not Admin-only - the web app needs this to
  // decide what to render before it knows whether the caller is an
  // Admin viewing AdminFeatureFlags.tsx or a Member who should just
  // never see a disabled feature's UI at all.
  "GET /me/inbox": async ({ userId }) => {
    // Inbox.tsx and TopNav's unread badge - the caller's conversations
    // with Facilitators and the announcements they've been sent.
    const entries = await inbox.listEntries(userId);
    return json(200, { entries, unreadCount: entries.filter((e) => e.unread).length });
  },

  "GET /me/inbox/{threadId}": async ({ claims, userId, p }) => {
    const thread = await inbox.getThread(p.threadId!);
    if (!thread) throw new HttpError(404, "Conversation not found");
    const entry = await inbox.getEntry(userId, thread.id);
    // A Facilitator appointed after a member's conversation began (no
    // entry of their own yet) or any Admin can still open it.
    let canSee = Boolean(entry);
    let isModerator = isAdmin(claims);
    if (!isModerator) {
      const m = await membership.getMembership(thread.chapterId, userId);
      isModerator = m?.role === "leader";
    }
    if (!canSee && thread.kind === "member" && isModerator) canSee = true;
    if (!canSee) throw new HttpError(404, "Conversation not found");
    if (entry?.unread) await inbox.markEntryRead(userId, thread.id);
    return json(200, {
      thread,
      messages: await inbox.listMessages(thread.id),
      // Announcements are one-way; a member's conversation takes
      // replies from the member and the group's Facilitators/Admins.
      canReply: thread.kind === "member" && (thread.memberId === userId || isModerator),
    });
  },

  "POST /me/inbox/{threadId}/messages": async ({
    event,
    claims,
    userId,
    userName,
    myProfilePictureUrl,
    p,
  }) => {
    const thread = await inbox.getThread(p.threadId!);
    if (!thread || thread.kind !== "member" || !thread.memberId) {
      throw new HttpError(404, "Conversation not found");
    }
    const isMember = thread.memberId === userId;
    let role: SenderRole = "member";
    if (isAdmin(claims)) role = "admin";
    const m = await membership.getMembership(thread.chapterId, userId);
    if (m?.role === "leader") role = "leader";
    if (!isMember && role === "member") throw new HttpError(404, "Conversation not found");
    if (isMember && !m) throw new HttpError(403, "Join the group first");
    const chapter = await chapters.getChapter(thread.chapterId);
    if (!chapter) throw new HttpError(404, "Group not found");
    const { body: rawBody } = parseBody(event, z.object({ body: z.string() }));
    const text = await toHttpError(async () => inbox.cleanBody(rawBody), 400);
    await toHttpError(
      () =>
        inboxSend.sendMemberMessage({
          chapter,
          memberId: thread.memberId!,
          memberName: thread.memberName ?? "Member",
          sender: {
            userId,
            name: userName,
            profilePictureUrl: myProfilePictureUrl,
            role: isMember ? "member" : role,
          },
          body: text,
        }),
      400,
    );
    return json(201, { threadId: thread.id });
  },

  "PUT /me/inbox/{threadId}/messages/{messageId}": async ({ event, userId, p }) => {
    const { body: rawBody } = parseBody(event, z.object({ body: z.string() }));
    const text = await toHttpError(async () => inbox.cleanBody(rawBody), 400);
    await changeOwnMessage(userId, p.threadId!, p.messageId!, text);
    return json(204, {});
  },

  "DELETE /me/inbox/{threadId}/messages/{messageId}": async ({ userId, p }) => {
    await changeOwnMessage(userId, p.threadId!, p.messageId!, null);
    return json(204, {});
  },

  "POST /chapters/{chapterId}/facilitator-messages": async ({
    event,
    userId,
    userName,
    myProfilePictureUrl,
    p,
  }) => {
    // A Member's feedback/question to their group's Facilitators -
    // continues their one conversation with them if it exists.
    const m = await membership.getMembership(p.chapterId!, userId);
    if (!m) throw new HttpError(403, "Join the group first");
    const chapter = await chapters.getChapter(p.chapterId!);
    if (!chapter) throw new HttpError(404, "Group not found");
    const b = parseBody(event, z.object({ body: z.string(), subject: z.string().optional() }));
    const text = await toHttpError(async () => inbox.cleanBody(b.body), 400);
    const subject =
      typeof b.subject === "string" ? b.subject.trim().slice(0, inbox.MAX_SUBJECT_LENGTH) : "";
    const thread = await toHttpError(
      () =>
        inboxSend.sendMemberMessage({
          chapter,
          memberId: userId,
          memberName: userName,
          sender: {
            userId,
            name: userName,
            profilePictureUrl: myProfilePictureUrl,
            role: "member",
          },
          body: text,
          subject,
        }),
      400,
    );
    return json(201, { threadId: thread.id });
  },

  "POST /chapters/{chapterId}/announcements": async ({
    event,
    claims,
    userId,
    userName,
    myProfilePictureUrl,
    p,
  }) => {
    // ContactMembers.tsx - a Facilitator's (or Admin's) message to
    // some or all of the group. { preview: true } only counts who it
    // would reach.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const chapter = await chapters.getChapter(p.chapterId!);
    if (!chapter) throw new HttpError(404, "Group not found");
    // audience's shape (and subject/body's limits) are inbox/send.ts's and
    // inbox/repo.ts's own checks; a preview carries no subject/body.
    const b = parseBody(
      event,
      z.object({
        audience: z.unknown(),
        preview: z.boolean().optional(),
        subject: z.string().optional(),
        body: z.string().optional(),
      }),
    );
    const audience = await toHttpError(async () => inboxSend.parseAudience(b.audience), 400);
    const recipients = await inboxSend.resolveAudience(chapter.id, audience, userId);
    if (b.preview === true) return json(200, { count: recipients.length });
    const subject = await toHttpError(async () => inbox.cleanSubject(b.subject), 400);
    const text = await toHttpError(async () => inbox.cleanBody(b.body), 400);
    const m = await membership.getMembership(chapter.id, userId);
    const thread = await toHttpError(
      () =>
        inboxSend.sendAnnouncement({
          chapter,
          sender: {
            userId,
            name: userName,
            profilePictureUrl: myProfilePictureUrl,
            role: m?.role === "leader" ? "leader" : "admin",
          },
          subject,
          body: text,
          recipients,
        }),
      400,
    );
    await audit.record(
      userId,
      "announcement.send",
      `${chapter.id}:${recipients.length} recipient(s)`,
    );
    return json(201, { threadId: thread.id, count: recipients.length });
  },
};
