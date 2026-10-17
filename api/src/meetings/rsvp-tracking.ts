import { DeleteCommand, GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { CheckIn, CheckInStatus, RsvpDecline, RsvpLogEntry, WaitlistEntry } from "../types.js";

// The attendance-tracking items beside a chapter's meetings (key shapes in
// types.ts): the append-only RSVP log, waitlist entries, "not going"
// answers, check-ins, and a Facilitator's private note about a member. None of them is an Rsvp item,
// so meetings/repo.ts's RSVP readers keep meaning exactly "going".

function chapterPk(chapterId: string) {
  return `CHAPTER#${chapterId}`;
}

async function queryAll<T>(chapterId: string, prefix: string): Promise<T[]> {
  const items: T[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": chapterPk(chapterId), ":prefix": prefix },
        ExclusiveStartKey: start,
      }),
    );
    items.push(...((page.Items ?? []) as T[]));
    start = page.LastEvaluatedKey;
  } while (start);
  return items;
}

function strip<T>(item: T & { PK?: unknown; SK?: unknown }): T {
  const { PK: _pk, SK: _sk, ...rest } = item;
  return rest as T;
}

// --- RSVP log ---------------------------------------------------------

export async function logRsvpEvent(entry: RsvpLogEntry): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        ...entry,
        PK: chapterPk(entry.chapterId),
        SK: `RSVPLOG#${entry.userId}#${entry.at}#${entry.date}`,
      },
    }),
  );
}

/** Oldest first. With `userId`, only that member's entries. */
export async function listRsvpLog(chapterId: string, userId?: string): Promise<RsvpLogEntry[]> {
  const items = await queryAll<RsvpLogEntry>(chapterId, userId ? `RSVPLOG#${userId}#` : "RSVPLOG#");
  return items.map(strip).sort((a, b) => a.at.localeCompare(b.at));
}

// --- Waitlist -----------------------------------------------------------

function waitlistKey(chapterId: string, date: string, userId: string) {
  return { PK: chapterPk(chapterId), SK: `MEETING#${date}#WAITLIST#${userId}` };
}

export async function joinWaitlist(chapterId: string, date: string, userId: string): Promise<void> {
  const entry: WaitlistEntry = { chapterId, date, userId, joinedAt: new Date().toISOString() };
  await ddb
    .send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: { ...entry, ...waitlistKey(chapterId, date, userId) },
        // A second tap keeps the original place in line.
        ConditionExpression: "attribute_not_exists(PK)",
      }),
    )
    .catch((err: unknown) => {
      if ((err as { name?: string }).name !== "ConditionalCheckFailedException") throw err;
    });
}

export async function getWaitlistEntry(
  chapterId: string,
  date: string,
  userId: string,
): Promise<WaitlistEntry | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: waitlistKey(chapterId, date, userId) }),
  );
  return result.Item ? strip(result.Item as WaitlistEntry) : undefined;
}

export async function leaveWaitlist(
  chapterId: string,
  date: string,
  userId: string,
): Promise<void> {
  await ddb.send(
    new DeleteCommand({ TableName: TABLE_NAME, Key: waitlistKey(chapterId, date, userId) }),
  );
}

/** First in line first. */
export async function listWaitlist(chapterId: string, date: string): Promise<WaitlistEntry[]> {
  const items = await queryAll<WaitlistEntry>(chapterId, `MEETING#${date}#WAITLIST#`);
  return items.map(strip).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
}

/** A moved meeting (meetings/repo.ts's moveMeeting) takes its line along. */
export async function moveWaitlist(
  chapterId: string,
  fromDate: string,
  toDate: string,
): Promise<void> {
  for (const entry of await listWaitlist(chapterId, fromDate)) {
    await ddb.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: { ...entry, date: toDate, ...waitlistKey(chapterId, toDate, entry.userId) },
      }),
    );
    await leaveWaitlist(chapterId, fromDate, entry.userId);
  }
}

// --- Not going ----------------------------------------------------------

function declineKey(chapterId: string, date: string, userId: string) {
  return { PK: chapterPk(chapterId), SK: `MEETING#${date}#DECLINE#${userId}` };
}

export async function decline(chapterId: string, date: string, userId: string): Promise<void> {
  const entry: RsvpDecline = { chapterId, date, userId, declinedAt: new Date().toISOString() };
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...entry, ...declineKey(chapterId, date, userId) },
    }),
  );
}

export async function getDecline(
  chapterId: string,
  date: string,
  userId: string,
): Promise<RsvpDecline | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: declineKey(chapterId, date, userId) }),
  );
  return result.Item ? strip(result.Item as RsvpDecline) : undefined;
}

export async function clearDecline(chapterId: string, date: string, userId: string): Promise<void> {
  await ddb.send(
    new DeleteCommand({ TableName: TABLE_NAME, Key: declineKey(chapterId, date, userId) }),
  );
}

export async function listDeclines(chapterId: string, date: string): Promise<RsvpDecline[]> {
  return (await queryAll<RsvpDecline>(chapterId, `MEETING#${date}#DECLINE#`)).map(strip);
}

// --- Check-in -----------------------------------------------------------

function checkInKey(chapterId: string, date: string, userId: string) {
  return { PK: chapterPk(chapterId), SK: `MEETING#${date}#CHECKIN#${userId}` };
}

export async function setCheckIn(
  chapterId: string,
  date: string,
  userId: string,
  status: CheckInStatus,
  by: string,
): Promise<CheckIn> {
  const item: CheckIn = { chapterId, date, userId, status, at: new Date().toISOString(), by };
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...item, ...checkInKey(chapterId, date, userId) },
    }),
  );
  return item;
}

export async function removeCheckIn(
  chapterId: string,
  date: string,
  userId: string,
): Promise<void> {
  await ddb.send(
    new DeleteCommand({ TableName: TABLE_NAME, Key: checkInKey(chapterId, date, userId) }),
  );
}

export async function listCheckIns(chapterId: string, date: string): Promise<CheckIn[]> {
  return (await queryAll<CheckIn>(chapterId, `MEETING#${date}#CHECKIN#`)).map(strip);
}

// --- Facilitator notes -----------------------------------------------------

// Never on the Membership item: that one feeds the member list every
// member can see, and is rewritten by profile syncs.
function noteKey(chapterId: string, userId: string) {
  return { PK: chapterPk(chapterId), SK: `FACNOTE#${userId}` };
}

export interface MemberNote {
  note: string;
  updatedAt: string;
  by: string;
}

export async function getMemberNote(chapterId: string, userId: string): Promise<MemberNote | null> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: noteKey(chapterId, userId) }),
  );
  if (!result.Item) return null;
  const { note, updatedAt, by } = result.Item as MemberNote;
  return { note, updatedAt, by };
}

export async function setMemberNote(
  chapterId: string,
  userId: string,
  note: string,
  by: string,
): Promise<void> {
  if (!note.trim()) {
    await ddb.send(new DeleteCommand({ TableName: TABLE_NAME, Key: noteKey(chapterId, userId) }));
    return;
  }
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        ...noteKey(chapterId, userId),
        note: note.trim(),
        updatedAt: new Date().toISOString(),
        by,
      },
    }),
  );
}
