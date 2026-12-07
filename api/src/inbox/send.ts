import * as membership from "../chapters/membership-repo.js";
import * as meetings from "../meetings/repo.js";
import * as tracking from "../meetings/rsvp-tracking.js";
import { getProfiles } from "../profile/repo.js";
import { sendPushToUser } from "../push/send.js";
import type {
  AnnouncementAudience,
  Chapter,
  InboxEntry,
  InboxRecipient,
  InboxThread,
  Membership,
  SenderRole,
} from "../types.js";
import * as inbox from "./repo.js";

// The two ways a direct message is sent (see types.ts's InboxThread):
// a Member writing to their group's Facilitators, and a Facilitator's
// announcement to an audience of the group's members.

export interface Sender {
  userId: string;
  name: string;
  profilePictureUrl: string | null;
  role: SenderRole;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const PUSH_CONCURRENCY = 25;

/** Push to many people, a few at a time. Never throws (sendPushToUser). */
async function pushAll(
  userIds: string[],
  message: { title: string; body: string; link: string },
): Promise<void> {
  for (let i = 0; i < userIds.length; i += PUSH_CONCURRENCY) {
    await Promise.all(
      userIds.slice(i, i + PUSH_CONCURRENCY).map((id) => sendPushToUser(id, message)),
    );
  }
}

export function parseAudience(value: unknown): AnnouncementAudience {
  const a = (value ?? {}) as Record<string, unknown>;
  const days = Number(a.days);
  switch (a.type) {
    case "all":
    case "leadership":
      return { type: a.type };
    case "custom": {
      const ids = Array.isArray(a.userIds) ? a.userIds.filter((x) => typeof x === "string") : [];
      if (ids.length === 0) throw new Error("Pick at least one member");
      return { type: "custom", userIds: ids as string[] };
    }
    case "active":
    case "inactive":
      if (!Number.isInteger(days) || days < 1 || days > 3650)
        throw new Error("Pick a number of days");
      return { type: a.type, days };
    case "rsvp": {
      const date = typeof a.date === "string" ? a.date : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Pick a meeting");
      const allowed = ["yes", "no", "waitlist", "none"] as const;
      const statuses = Array.isArray(a.statuses)
        ? allowed.filter((s) => (a.statuses as unknown[]).includes(s))
        : [];
      if (statuses.length === 0) throw new Error("Pick at least one RSVP status");
      return { type: "rsvp", date, statuses };
    }
    default:
      throw new Error("Pick who to send this to");
  }
}

/** The group's members an audience covers, sender excluded. */
export async function resolveAudience(
  chapterId: string,
  audience: AnnouncementAudience,
  senderId: string,
  now = new Date(),
): Promise<Membership[]> {
  const members = await membership.listMembers(chapterId);
  let chosen: Membership[];
  switch (audience.type) {
    case "all":
      chosen = members;
      break;
    case "leadership":
      chosen = members.filter((m) => m.role === "leader");
      break;
    case "custom": {
      const wanted = new Set(audience.userIds);
      chosen = members.filter((m) => wanted.has(m.userId));
      break;
    }
    case "active":
    case "inactive": {
      const profiles = await getProfiles(members.map((m) => m.userId));
      const since = now.getTime() - audience.days * DAY_MS;
      chosen = members.filter((m) => {
        const at = profiles.get(m.userId)?.lastActiveAt;
        const active = at !== undefined && Date.parse(at) >= since;
        return audience.type === "active" ? active : !active;
      });
      break;
    }
    case "rsvp": {
      const [going, declined, waitlist] = await Promise.all([
        meetings.listRsvps(chapterId, audience.date),
        tracking.listDeclines(chapterId, audience.date),
        tracking.listWaitlist(chapterId, audience.date),
      ]);
      const yes = new Set(going.map((r) => r.userId));
      const no = new Set(declined.map((r) => r.userId));
      const waiting = new Set(waitlist.map((r) => r.userId));
      const wants = new Set(audience.statuses);
      chosen = members.filter((m) => {
        if (yes.has(m.userId)) return wants.has("yes");
        if (waiting.has(m.userId)) return wants.has("waitlist");
        if (no.has(m.userId)) return wants.has("no");
        return wants.has("none");
      });
      break;
    }
  }
  return chosen.filter((m) => m.userId !== senderId);
}

const DELIVERY_CONCURRENCY = 25;

/** Who an announcement went to, by name, for the sender's record. */
function recipientsOf(recipients: Membership[]): InboxRecipient[] {
  return recipients.map((m) => ({ userId: m.userId, name: m.userName?.trim() || "Member" }));
}

export async function sendAnnouncement(input: {
  chapter: Chapter;
  sender: Sender;
  subject: string;
  body: string;
  recipients: Membership[];
}): Promise<InboxThread> {
  const { chapter, sender, subject, body, recipients } = input;
  if (recipients.length === 0) throw new Error("Nobody matches who you picked");
  const now = new Date().toISOString();
  const thread: InboxThread = {
    id: inbox.newAnnouncementId(),
    kind: "announcement",
    chapterId: chapter.id,
    chapterName: chapter.name,
    subject,
    createdBy: sender.userId,
    createdAt: now,
    recipientCount: recipients.length,
    recipients: recipientsOf(recipients),
  };
  await inbox.putThread(thread);
  const message = await inbox.addMessage({
    threadId: thread.id,
    chapterId: chapter.id,
    senderId: sender.userId,
    senderName: sender.name,
    senderProfilePictureUrl: sender.profilePictureUrl,
    senderRole: sender.role,
    body,
    sentAt: now,
  });
  // One conversation per person: each recipient gets it in their own
  // conversation with the group's Facilitators (created if it's their
  // first), where they can answer it and where a Facilitator finds it
  // with everything else said with that person.
  const entries: InboxEntry[] = [];
  for (let i = 0; i < recipients.length; i += DELIVERY_CONCURRENCY) {
    entries.push(
      ...(await Promise.all(
        recipients.slice(i, i + DELIVERY_CONCURRENCY).map(async (m): Promise<InboxEntry> => {
          const memberName = m.userName?.trim() || "Member";
          const threadId = inbox.memberThreadId(chapter.id, m.userId);
          let conversation = await inbox.getThread(threadId);
          if (!conversation) {
            conversation = {
              id: threadId,
              kind: "member",
              chapterId: chapter.id,
              chapterName: chapter.name,
              subject,
              memberId: m.userId,
              memberName,
              createdBy: sender.userId,
              createdAt: now,
            };
            await inbox.putThread(conversation);
          }
          await inbox.addMessage({
            threadId,
            chapterId: chapter.id,
            senderId: sender.userId,
            senderName: sender.name,
            senderProfilePictureUrl: sender.profilePictureUrl,
            senderRole: sender.role,
            body,
            subject,
            id: message.id,
            sentAt: now,
            announcementId: thread.id,
          });
          // Only the recipient's row moves: the Facilitators' rows for
          // these conversations are left where they are, so one message to
          // the whole group doesn't push every member to the top of their
          // Inbox - the sender has it once, under "Sent".
          return {
            userId: m.userId,
            threadId,
            kind: "member",
            chapterId: chapter.id,
            chapterName: chapter.name,
            subject: conversation.subject,
            withName: chapter.name,
            lastSnippet: inbox.snippetOf(body),
            lastSenderName: sender.name,
            lastAt: now,
            unread: true,
          };
        }),
      )),
    );
  }
  // The sender's own copy, under "Sent".
  entries.push({
    userId: sender.userId,
    threadId: thread.id,
    kind: thread.kind,
    chapterId: chapter.id,
    chapterName: chapter.name,
    subject,
    withName: chapter.name,
    lastSnippet: inbox.snippetOf(body),
    lastSenderName: sender.name,
    lastAt: now,
    unread: false,
    sent: true,
    recipientCount: recipients.length,
  });
  await inbox.putEntries(entries);
  for (let i = 0; i < recipients.length; i += PUSH_CONCURRENCY) {
    await Promise.all(
      recipients.slice(i, i + PUSH_CONCURRENCY).map((m) =>
        sendPushToUser(m.userId, {
          title: `${chapter.name}: ${subject}`,
          body: inbox.snippetOf(body),
          link: `/inbox/${inbox.memberThreadId(chapter.id, m.userId)}`,
        }),
      ),
    );
  }
  return thread;
}

/** A message in a Member's conversation with their group's Facilitators -
 *  from the Member, or a Facilitator/Admin replying. */
export async function sendMemberMessage(input: {
  chapter: Chapter;
  memberId: string;
  memberName: string;
  sender: Sender;
  body: string;
  /** Only used when this starts the conversation. */
  subject?: string;
}): Promise<InboxThread> {
  const { chapter, memberId, memberName, sender, body } = input;
  const threadId = inbox.memberThreadId(chapter.id, memberId);
  let thread = await inbox.getThread(threadId);
  const leaders = (await membership.listLeaders(chapter.id)).filter((l) => l.userId !== memberId);
  if (!thread) {
    if (leaders.length === 0) throw new Error("This group has no Facilitators yet");
    thread = {
      id: threadId,
      kind: "member",
      chapterId: chapter.id,
      chapterName: chapter.name,
      subject: input.subject?.trim() || `Message from ${memberName}`,
      memberId,
      memberName,
      createdBy: sender.userId,
      createdAt: new Date().toISOString(),
    };
    await inbox.putThread(thread);
  }
  const message = await inbox.addMessage({
    threadId,
    chapterId: chapter.id,
    senderId: sender.userId,
    senderName: sender.name,
    senderProfilePictureUrl: sender.profilePictureUrl,
    senderRole: sender.role,
    body,
    subject: input.subject?.trim() || undefined,
  });
  const base = {
    threadId,
    kind: thread.kind,
    chapterId: chapter.id,
    chapterName: chapter.name,
    subject: thread.subject,
    lastSnippet: inbox.snippetOf(body),
    lastSenderName: sender.name,
    lastAt: message.sentAt,
  };
  // Every current Facilitator sees the conversation - including one
  // appointed after it started - plus the Member, and whoever replied
  // (an Admin who isn't a Facilitator here).
  const participants = new Map<string, string>([[memberId, chapter.name]]);
  for (const l of leaders) participants.set(l.userId, memberName);
  if (!participants.has(sender.userId)) participants.set(sender.userId, memberName);
  const entries: InboxEntry[] = [...participants].map(([userId, withName]) => ({
    ...base,
    userId,
    withName,
    unread: userId !== sender.userId,
  }));
  await inbox.putEntries(entries);
  await pushAll(
    entries.filter((e) => e.unread).map((e) => e.userId),
    {
      title: sender.userId === memberId ? `${memberName} (${chapter.name})` : chapter.name,
      body: inbox.snippetOf(body),
      link: `/inbox/${threadId}`,
    },
  );
  return thread;
}
