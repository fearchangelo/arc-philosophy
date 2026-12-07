// One-off migration (2026-12): announcements sent before the Inbox became
// one conversation per person (api/src/inbox/send.ts's sendAnnouncement)
// only lived in their own a-<ulid> thread. For each of those, this:
//   - records who it went to on the thread (InboxThread.recipients), so
//     the sender sees the names;
//   - copies its message(s) into each recipient's own conversation with
//     the group's Facilitators (same id/time, creating the conversation
//     if needed) - what a new announcement does;
//   - moves the recipient's Inbox row from the announcement thread to
//     that conversation (keeping it unread if it was).
// The sender's "Sent" row stays. Idempotent: a thread that already has
// `recipients` is skipped.
//   TABLE_NAME=... npx tsx scripts/maintenance/migrate-announcements-per-person.ts [--apply]
// Without --apply it only prints what it would do.
import { DeleteCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../../api/src/lib/dynamo.js";
import * as inbox from "../../api/src/inbox/repo.js";
import { getMembership } from "../../api/src/chapters/membership-repo.js";
import { getProfiles } from "../../api/src/profile/repo.js";
import type { InboxEntry, InboxRecipient, InboxThread } from "../../api/src/types.js";

const apply = process.argv.includes("--apply");

async function scanAll(filter: string, values: Record<string, string>) {
  const items: Record<string, unknown>[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        FilterExpression: filter,
        ExpressionAttributeValues: values,
        ExclusiveStartKey: start,
      }),
    );
    items.push(...(page.Items ?? []));
    start = page.LastEvaluatedKey;
  } while (start);
  return items;
}

function strip<T>(item: Record<string, unknown>): T {
  const { PK: _pk, SK: _sk, ...rest } = item;
  return rest as T;
}

async function main() {
  if (!TABLE_NAME) throw new Error("Set TABLE_NAME");
  const threads = (
    await scanAll("begins_with(PK, :pk) AND SK = :meta", { ":pk": "THREAD#a-", ":meta": "META" })
  ).map((i) => strip<InboxThread>(i));
  const entries = (
    await scanAll("begins_with(PK, :pk) AND begins_with(SK, :sk)", {
      ":pk": "USER#",
      ":sk": "INBOX#a-",
    })
  ).map((i) => strip<InboxEntry>(i));
  console.log(`${threads.length} announcement(s), ${entries.length} announcement Inbox row(s)`);

  for (const thread of threads) {
    if (thread.recipients) {
      console.log(`${thread.id}: already migrated - skipping`);
      continue;
    }
    const received = entries.filter((e) => e.threadId === thread.id && !e.sent);
    const messages = await inbox.listMessages(thread.id);
    const last = messages[messages.length - 1];
    if (!last) {
      console.warn(`${thread.id}: no messages - skipping`);
      continue;
    }
    const profiles = await getProfiles(received.map((e) => e.userId));
    const recipients: InboxRecipient[] = [];
    for (const e of received) {
      const m = await getMembership(thread.chapterId, e.userId);
      const p = profiles.get(e.userId);
      const name = (m?.userName ?? p?.displayName ?? "").trim() || "Member";
      recipients.push({ userId: e.userId, name });
    }
    console.log(
      `${thread.id} (${thread.chapterName}, "${thread.subject}", ${thread.createdAt}): ` +
        `${messages.length} message(s) -> ${recipients.map((r) => r.name).join(", ") || "nobody"}`,
    );
    if (!apply) continue;

    for (const [i, r] of recipients.entries()) {
      const old = received[i]!;
      const threadId = inbox.memberThreadId(thread.chapterId, r.userId);
      let conversation = await inbox.getThread(threadId);
      if (!conversation) {
        conversation = {
          id: threadId,
          kind: "member",
          chapterId: thread.chapterId,
          chapterName: thread.chapterName,
          subject: thread.subject,
          memberId: r.userId,
          memberName: r.name,
          createdBy: thread.createdBy,
          createdAt: thread.createdAt,
        };
        await inbox.putThread(conversation);
      }
      for (const msg of messages) {
        await inbox.addMessage({
          threadId,
          chapterId: msg.chapterId,
          senderId: msg.senderId,
          senderName: msg.senderName,
          senderProfilePictureUrl: msg.senderProfilePictureUrl,
          senderRole: msg.senderRole,
          body: msg.body,
          subject: thread.subject,
          id: msg.id,
          sentAt: msg.sentAt,
          announcementId: thread.id,
        });
      }
      // Their Inbox row moves to the conversation - only replacing its
      // preview if the announcement is newer than what's there.
      const current = await inbox.getEntry(r.userId, threadId);
      const unread = Boolean(old.unread || current?.unread);
      if (!current || current.lastAt < last.sentAt) {
        await inbox.putEntries([
          {
            userId: r.userId,
            threadId,
            kind: "member",
            chapterId: thread.chapterId,
            chapterName: thread.chapterName,
            subject: conversation.subject,
            withName: thread.chapterName,
            lastSnippet: old.lastSnippet,
            lastSenderName: old.lastSenderName,
            lastAt: old.lastAt,
            unread,
          },
        ]);
      } else if (unread !== current.unread) {
        await inbox.putEntries([{ ...current, unread }]);
      }
      await ddb.send(
        new DeleteCommand({
          TableName: TABLE_NAME,
          Key: { PK: `USER#${r.userId}`, SK: `INBOX#${thread.id}` },
        }),
      );
    }
    await inbox.putThread({ ...thread, recipients, recipientCount: recipients.length });
    console.log(`  migrated`);
  }
  console.log(apply ? "\nDone." : "\nDry run - nothing written. Re-run with --apply.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
