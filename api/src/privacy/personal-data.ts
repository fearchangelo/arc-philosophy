import { DeleteCommand, ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { getChapter } from "../chapters/repo.js";
import { leaveChapter } from "../chapters/membership-repo.js";
import { deleteCognitoUser, getUserSummary } from "../admin/users-repo.js";
import { deleteProfilePhotos } from "../media/presign.js";

// GDPR / UK GDPR subject access and erasure ("Download my data", "Delete my
// account" - Profile.tsx, AdminMemberDetails.tsx). One Scan finds every
// item that is about, or was written by, one person, wherever it lives in
// the single table - by key (their USER# partition, MEMBER#/BANNED#/
// FACNOTE#/RSVPLOG# rows) or by an attribute naming them (userId,
// senderId, reportedBy, ...). A Scan rather than per-chapter Queries on
// purpose: the person may have data in groups they've since left, and
// nothing indexes those. The whole table is well under a megabyte today;
// revisit (a per-user index, or an async job) if it ever grows past what
// a 10-second Lambda can scan.

/** What a removed person's id becomes wherever a record has to stay
 *  (the audit log, someone else's report, a check-in they recorded). */
export const DELETED_USER = "deleted-user";
const DELETED_NAME = "Deleted member";

/** Fields that record who *did* something - scrubbed, not deleted, when
 *  the record itself belongs to someone else. */
const ACTOR_FIELDS = [
  "by",
  "bannedBy",
  "suspendedBy",
  "resolvedBy",
  "decidedBy",
  "actorId",
  "suggestedBy",
  "reportedBy",
];

type Item = Record<string, unknown> & { PK: string; SK: string };

export async function findPersonalItems(sub: string): Promise<Item[]> {
  const items: Item[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        FilterExpression: [
          "PK = :userPk",
          "SK IN (:member, :banned, :note)",
          "begins_with(SK, :log)",
          "userId = :sub",
          "senderId = :sub",
          "reportedUserId = :sub",
          "contains(#target, :sub)",
          ...ACTOR_FIELDS.map((f) => `#${f} = :sub`),
        ].join(" OR "),
        ExpressionAttributeNames: {
          "#target": "target",
          ...Object.fromEntries(ACTOR_FIELDS.map((f) => [`#${f}`, f])),
        },
        ExpressionAttributeValues: {
          ":sub": sub,
          ":userPk": `USER#${sub}`,
          ":member": `MEMBER#${sub}`,
          ":banned": `BANNED#${sub}`,
          ":note": `FACNOTE#${sub}`,
          ":log": `RSVPLOG#${sub}#`,
        },
        ExclusiveStartKey: start,
      }),
    );
    items.push(...((page.Items ?? []) as Item[]));
    start = page.LastEvaluatedKey;
  } while (start);
  return items;
}

export type ItemKind =
  | "profile"
  | "notification"
  | "device"
  | "membership"
  | "ban"
  | "rsvp"
  | "waitlist"
  | "decline"
  | "checkIn"
  | "review"
  | "reviewDismissed"
  | "rsvpHistory"
  | "facilitatorNote"
  | "chatMessage"
  | "reportFiled"
  | "reportAbout"
  | "topicSuggestion"
  | "auditByThem"
  | "auditAboutThem"
  /** Their own entries in the Member activity log - deleted with them. */
  | "activity"
  /** Someone else's record that only names them as the one who did it
   *  (a check-in they recorded, a ban they issued) - not theirs to export,
   *  scrubbed on deletion. */
  | "actedOnOthers";

export function classify(item: Item, sub: string): ItemKind {
  const { PK, SK } = item;
  if (PK === `USER#${sub}`) {
    if (SK === "PROFILE") return "profile";
    if (SK.startsWith("DEVICE#")) return "device";
    return "notification";
  }
  if (SK === `MEMBER#${sub}`) return "membership";
  if (SK === `BANNED#${sub}`) return "ban";
  if (SK === `FACNOTE#${sub}`) return "facilitatorNote";
  if (SK.startsWith(`RSVPLOG#${sub}#`)) return "rsvpHistory";
  if (PK === "ADMIN#AUDIT") return item.actorId === sub ? "auditByThem" : "auditAboutThem";
  // Someone else's activity only ever names them in its target (a report
  // they were the subject of) - that stays the reporter's, scrubbed.
  if (PK === "ADMIN#ACTIVITY") return item.actorId === sub ? "activity" : "actedOnOthers";
  if (PK === "TOPIC_SUGGESTIONS" && item.suggestedBy === sub) return "topicSuggestion";
  if (SK.startsWith("REPORT#")) {
    if (item.reportedUserId === sub) return "reportAbout";
    if (item.reportedBy === sub) return "reportFiled";
  }
  if (SK.startsWith("MESSAGE#") && item.senderId === sub) return "chatMessage";
  if (item.userId === sub) {
    if (SK.includes("#RSVP#")) return "rsvp";
    if (SK.includes("#WAITLIST#")) return "waitlist";
    if (SK.includes("#DECLINE#")) return "decline";
    if (SK.includes("#CHECKIN#")) return "checkIn";
    if (SK.includes("#REVIEW_DISMISSED#")) return "reviewDismissed";
    if (SK.includes("#REVIEW#")) return "review";
  }
  return "actedOnOthers";
}

function clean(item: Item): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(item).filter(([k]) => !["PK", "SK"].includes(k) && !/^GSI\d/.test(k)),
  );
}

function omit(record: Record<string, unknown>, ...keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => !keys.includes(k)));
}

// Everything the app holds about one person, as one JSON document - a
// subject access request's answer. Other people's identities are left out
// where a record is about this person but written by someone else (who
// reported them, which Facilitator wrote a note or recorded a check-in).
export async function exportPersonalData(sub: string): Promise<Record<string, unknown>> {
  const [items, account] = await Promise.all([findPersonalItems(sub), getUserSummary(sub)]);
  const byKind = new Map<ItemKind, Record<string, unknown>[]>();
  const chapterIds = new Set<string>();
  for (const item of items) {
    const kind = classify(item, sub);
    if (kind === "actedOnOthers") continue;
    const record = clean(item);
    if (typeof record.chapterId === "string") chapterIds.add(record.chapterId);
    byKind.set(kind, [...(byKind.get(kind) ?? []), record]);
  }
  const names = new Map<string, string>();
  await Promise.all(
    [...chapterIds].map(async (id) => names.set(id, (await getChapter(id))?.name ?? id)),
  );
  const list = (kind: ItemKind, strip: string[] = []) =>
    (byKind.get(kind) ?? []).map((r) => ({
      ...(typeof r.chapterId === "string" ? { group: names.get(r.chapterId) } : {}),
      ...omit(r, ...strip),
    }));

  return {
    exportedAt: new Date().toISOString(),
    about:
      "Everything Practical Philosophy Network holds about you. Questions: privacy@practicalphilosophy.club",
    account: account
      ? {
          id: sub,
          email: account.email,
          phone: account.phone || null,
          name: account.displayName,
          createdAt: account.createdAt,
          isAdmin: account.isAdmin,
        }
      : { id: sub },
    profile: list("profile", ["suspendedBy"])[0] ?? null,
    groups: list("membership"),
    rsvps: list("rsvp"),
    waitlist: list("waitlist"),
    notGoing: list("decline"),
    rsvpHistory: list("rsvpHistory", ["by"]),
    checkIns: list("checkIn", ["by"]),
    facilitatorNotesAboutYou: list("facilitatorNote", ["by"]),
    reviews: list("review"),
    dismissedReviewReminders: list("reviewDismissed"),
    chatMessages: list("chatMessage"),
    reportsYouMade: list("reportFiled"),
    reportsAboutYou: list("reportAbout", ["reportedBy", "reportedByName", "resolvedBy"]),
    bans: list("ban", ["bannedBy"]),
    topicSuggestions: list("topicSuggestion", ["decidedBy"]),
    notifications: list("notification"),
    devices: list("device", ["token"]),
    actionsYouTook: list("auditByThem"),
    actionsAboutYou: list("auditAboutThem", ["actorId"]),
    activity: list("activity", ["ttl"]),
  };
}

const DELETE_KINDS: ReadonlySet<ItemKind> = new Set([
  "profile",
  "notification",
  "device",
  "ban",
  "rsvp",
  "waitlist",
  "decline",
  "checkIn",
  "review",
  "reviewDismissed",
  "rsvpHistory",
  "facilitatorNote",
  "chatMessage",
  "reportAbout",
  "activity",
]);

export interface DeletionSummary {
  deleted: number;
  anonymized: number;
  groupsLeft: number;
}

// "Delete my account" - removes everything about them, keeps only records
// that belong to someone else or to the network's moderation history (the
// audit log, a report they filed, a ban they issued), with their identity
// replaced by DELETED_USER. Then their profile photos and, last, the sign-
// in account itself (after which their tokens stop working).
export async function deletePersonalData(sub: string): Promise<DeletionSummary> {
  const items = await findPersonalItems(sub);
  const summary: DeletionSummary = { deleted: 0, anonymized: 0, groupsLeft: 0 };
  for (const item of items) {
    const kind = classify(item, sub);
    if (kind === "membership") {
      // Through leaveChapter, so the group's member count stays right.
      await leaveChapter(item.chapterId as string, sub);
      summary.groupsLeft += 1;
      continue;
    }
    if (DELETE_KINDS.has(kind)) {
      await ddb.send(
        new DeleteCommand({ TableName: TABLE_NAME, Key: { PK: item.PK, SK: item.SK } }),
      );
      summary.deleted += 1;
      continue;
    }
    const sets: Record<string, unknown> = {};
    for (const field of ACTOR_FIELDS) if (item[field] === sub) sets[field] = DELETED_USER;
    if (item.reportedBy === sub) sets.reportedByName = DELETED_NAME;
    if (item.suggestedBy === sub) sets.suggestedByName = DELETED_NAME;
    if (typeof item.target === "string" && item.target.includes(sub)) {
      sets.target = item.target.split(sub).join(DELETED_USER);
    }
    const fields = Object.keys(sets);
    if (fields.length === 0) continue;
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: item.PK, SK: item.SK },
        UpdateExpression: `SET ${fields.map((f) => `#${f} = :${f}`).join(", ")}`,
        ExpressionAttributeNames: Object.fromEntries(fields.map((f) => [`#${f}`, f])),
        ExpressionAttributeValues: Object.fromEntries(fields.map((f) => [`:${f}`, sets[f]])),
      }),
    );
    summary.anonymized += 1;
  }
  await deleteProfilePhotos(sub);
  await deleteCognitoUser(sub);
  return summary;
}
