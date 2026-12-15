import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { hasMeetingStarted, localDateIn, zonedTimeToUtc } from "../lib/timezone.js";
import { matchesRecurrence, nextRecurringDates } from "./occurrences.js";
import type {
  Meeting,
  MeetingOrVirtual,
  MeetingReview,
  RecurrenceRule,
  Rsvp,
  RsvpDecline,
  RsvpSettings,
  VirtualMeeting,
  WaitlistEntry,
} from "../types.js";

// Single-table key shapes (see docs/PLAN.md's Stack section):
//   PK=CHAPTER#<id>, SK=RECURRENCE                   -> RecurrenceRule (at
//     most one per chapter for Phase 2 - SPEC.md's Meetings section)
//   PK=CHAPTER#<id>, SK=MEETING#<date>                -> Meeting
//   PK=CHAPTER#<id>, SK=MEETING#<date>#RSVP#<userId>  -> Rsvp
// A materialized Meeting and its RSVPs share the "MEETING#<date>" prefix,
// so listing meetings filters on `attribute_exists(source)` (only Meeting
// items have it) rather than a second index.

function chapterPk(chapterId: string) {
  return `CHAPTER#${chapterId}`;
}

function recurrenceKey(chapterId: string) {
  return { PK: chapterPk(chapterId), SK: "RECURRENCE" };
}

function meetingKey(chapterId: string, date: string) {
  return { PK: chapterPk(chapterId), SK: `MEETING#${date}` };
}

function rsvpKey(chapterId: string, date: string, userId: string) {
  return { PK: chapterPk(chapterId), SK: `MEETING#${date}#RSVP#${userId}` };
}

export async function setRecurrence(rule: RecurrenceRule): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...rule, ...recurrenceKey(rule.chapterId) },
    }),
  );
}

export async function getRecurrence(chapterId: string): Promise<RecurrenceRule | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: recurrenceKey(chapterId) }),
  );
  return result.Item as RecurrenceRule | undefined;
}

export async function removeRecurrence(chapterId: string): Promise<void> {
  await ddb.send(new DeleteCommand({ TableName: TABLE_NAME, Key: recurrenceKey(chapterId) }));
}

// Items written before Meeting.status existed have none - default them to
// "scheduled" at every read boundary rather than backfilling the whole
// table.
function withDefaultStatus(m: Meeting): Meeting {
  return { ...m, status: m.status ?? "scheduled" };
}

export async function getMeeting(chapterId: string, date: string): Promise<Meeting | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: meetingKey(chapterId, date) }),
  );
  const item = result.Item as Meeting | undefined;
  return item && withDefaultStatus(item);
}

// A single date's meeting for MeetingDetail.tsx (the deep-linkable meeting
// page) - materialized if it has one, otherwise a virtual recurring
// occurrence if `date` matches the chapter's recurrence rule, otherwise
// undefined (nothing scheduled for that date). Read-only, unlike
// ensureMeeting below: a GET must never materialize a row as a side effect.
export async function getMeetingOrVirtual(
  chapterId: string,
  date: string,
): Promise<MeetingOrVirtual | undefined> {
  const existing = await getMeeting(chapterId, date);
  if (existing) return { ...existing, materialized: true };

  const recurrence = await getRecurrence(chapterId);
  if (recurrence && matchesRecurrence(recurrence, date)) {
    return {
      chapterId,
      date,
      time: recurrence.time,
      address: recurrence.address,
      instructions: recurrence.instructions ?? null,
      source: "recurring",
      materialized: false,
      status: "scheduled",
    };
  }

  return undefined;
}

// GSI1 attributes for cross-chapter date-range queries (analytics/repo.ts,
// collation/repo.ts) - see table.ts's comment on GSI1.
function meetingGsiKeys(chapterId: string, date: string) {
  return { GSI1PK: "MEETING", GSI1SK: `${date}#${chapterId}` };
}

// Conditioned on the item not already existing: without this, two
// concurrent first-ever writes to the same not-yet-materialized date (e.g.
// a Member's rsvp() racing a Leader's reportAttendance()) could each pass
// ensureMeeting's Get-sees-nothing check and then overwrite each other via
// an unconditional Put - silently wiping out whichever one landed first
// (attendanceCount included). On a lost race, re-fetch and return the
// item the other caller just wrote instead of clobbering it.
async function putMeeting(
  chapterId: string,
  date: string,
  fields: Pick<Meeting, "time" | "address" | "source"> & {
    topic?: string | null;
    instructions?: string | null;
    imageUrl?: string | null;
    rsvpSettings?: RsvpSettings | null;
  },
  options: {
    /** Overwrite whatever's already there instead of the default
     *  create-if-absent behavior - only safe when the caller has already
     *  confirmed the existing item is a canceled meeting (see
     *  createManualMeeting below). ensureMeeting's own call must never set
     *  this: it materializes virtual occurrences opportunistically and can
     *  race another caller doing the same thing, which the default
     *  attribute_not_exists guard is what makes safe. */
    replace?: boolean;
  } = {},
): Promise<Meeting> {
  const meeting: Meeting = {
    chapterId,
    date,
    time: fields.time,
    address: fields.address,
    source: fields.source,
    topic: fields.topic ?? null,
    instructions: fields.instructions ?? null,
    attendanceCount: null,
    photoUrl: null,
    status: "scheduled",
    ...(fields.imageUrl ? { imageUrl: fields.imageUrl } : {}),
    ...(fields.rsvpSettings ? { rsvpSettings: fields.rsvpSettings } : {}),
    createdAt: new Date().toISOString(),
  };
  try {
    await ddb.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: { ...meeting, ...meetingKey(chapterId, date), ...meetingGsiKeys(chapterId, date) },
        ...(options.replace ? {} : { ConditionExpression: "attribute_not_exists(PK)" }),
      }),
    );
    return meeting;
  } catch (err) {
    if (!(err instanceof ConditionalCheckFailedException)) throw err;
    const existing = await getMeeting(chapterId, date);
    if (!existing) throw err; // deleted between the failed condition and this re-fetch - genuinely unexpected
    return existing;
  }
}

// Meetings across every chapter within [fromDate, toDate] (inclusive,
// YYYY-MM-DD), sorted by date - the query analytics/repo.ts and
// collation/repo.ts both build on.
export async function listMeetingsInRange(fromDate: string, toDate: string): Promise<Meeting[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk AND GSI1SK BETWEEN :from AND :to",
      ExpressionAttributeValues: {
        ":pk": "MEETING",
        ":from": `${fromDate}#`,
        // "#" sorts below any real chapter-id character, and "~" sorts
        // above any of them, so this bound includes every chapter for
        // `toDate` without needing to know actual chapter ids.
        ":to": `${toDate}#~`,
      },
    }),
  );
  return (result.Items ?? []) as Meeting[];
}

// The not-yet-materialized recurring occurrences listMeetingsInRange can't
// see (they have no item, so nothing on GSI1) for each of `chapterIds`,
// within [max(fromDate, today), toDate] - so the Admin "Upcoming Meetings"
// view (handler.ts's GET /admin/meetings) shows every scheduled meeting,
// not just the few someone has already RSVP'd to. `materialized` is the
// set of "<chapterId>#<date>" keys already returned by
// listMeetingsInRange (canceled ones included), which suppress that
// date's virtual occurrence - same rule as listUpcomingMeetings.
export async function listVirtualOccurrencesInRange(
  chapterIds: string[],
  fromDate: string,
  toDate: string,
  materialized: Set<string>,
  now = new Date(),
): Promise<VirtualMeeting[]> {
  const today = now.toISOString().slice(0, 10);
  const start = fromDate > today ? fromDate : today;
  if (start > toDate) return [];
  // Same count-from-a-day-window conversion as listUpcomingMeetings.
  const days = (Date.parse(toDate) - Date.parse(start)) / (24 * 60 * 60 * 1000);
  const maxOccurrences = Math.ceil(days / 7) + 1;

  const perChapter = await Promise.all(
    chapterIds.map(async (chapterId) => {
      const recurrence = await getRecurrence(chapterId);
      if (!recurrence) return [];
      return nextRecurringDates(recurrence, maxOccurrences, new Date(start))
        .filter((date) => date <= toDate && !materialized.has(`${chapterId}#${date}`))
        .map((date): VirtualMeeting => ({
          chapterId,
          date,
          time: recurrence.time,
          address: recurrence.address,
          instructions: recurrence.instructions ?? null,
          source: "recurring",
          materialized: false,
          status: "scheduled",
        }));
    }),
  );
  return perChapter.flat();
}

// Admin-only bulk cleanup (AdminMeetings.tsx's "Delete selected") -
// e.g. purging test/seed data or a batch of mistakenly-created meetings.
// Only removes the Meeting item itself, not its RSVPs (SK-prefix siblings)
// - a small amount of orphaned RSVP data for a deleted meeting is harmless
// and never independently queried outside that meeting's own detail view.
// BatchWriteCommand caps at 25 items per call, hence the chunking.
export async function deleteMeetings(
  items: Array<{ chapterId: string; date: string }>,
): Promise<number> {
  const chunks: (typeof items)[] = [];
  for (let i = 0; i < items.length; i += 25) chunks.push(items.slice(i, i + 25));

  for (const chunk of chunks) {
    await ddb.send(
      new BatchWriteCommand({
        RequestItems: {
          [TABLE_NAME]: chunk.map(({ chapterId, date }) => ({
            DeleteRequest: { Key: meetingKey(chapterId, date) },
          })),
        },
      }),
    );
  }
  return items.length;
}

// The Leader/Admin "cancel an upcoming meeting" action (handler.ts's
// DELETE .../meetings/{date}) - a soft cancel (status flip), not a delete:
// see Meeting.status's comment for why the item is kept. Materializes a
// still-virtual recurring occurrence first (ensureMeeting) - otherwise
// there'd be no item to flip, and the date would keep reappearing from
// the recurrence (e.g. AdminMeetingsView.tsx's bulk cancel, which lists
// virtual occurrences too). Refuses a second cancel of the same meeting
// so a repeat call can't fan out duplicate meeting_canceled
// notifications.
export async function cancelMeeting(chapterId: string, date: string): Promise<Meeting> {
  const existing = await ensureMeeting(chapterId, date);
  if (existing.status === "canceled") throw new Error("This meeting is already canceled");

  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: meetingKey(chapterId, date),
      UpdateExpression: "SET #status = :canceled",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":canceled": "canceled" },
      ConditionExpression: "attribute_exists(PK)",
      ReturnValues: "ALL_NEW",
    }),
  );
  return withDefaultStatus(result.Attributes as Meeting);
}

// The Leader/Admin "change this meeting's time/address" action (handler.
// ts's PUT .../meetings/{date}) - materializes a still-virtual occurrence
// first (ensureMeeting), so this also works for "we're moving this
// week's recurring meeting" before anyone's RSVP'd. Refuses to edit a
// canceled meeting - there's nothing to reschedule once it's off.
export interface MeetingEdits {
  time?: string;
  address?: string;
  instructions?: string | null;
  topic?: string | null;
  /** null removes the meeting's own image (back to the group photo). */
  imageUrl?: string | null;
  /** null clears the meeting's own settings (back to its series'). */
  rsvpSettings?: RsvpSettings | null;
}

export async function updateMeetingDetails(
  chapterId: string,
  date: string,
  edits: MeetingEdits,
): Promise<Meeting> {
  const current = await ensureMeeting(chapterId, date);
  if (current.status === "canceled") throw new Error("This meeting has been canceled");

  const sets: string[] = [];
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(edits)) {
    if (value === undefined) continue;
    sets.push(`#${field} = :${field}`);
    names[`#${field}`] = field;
    values[`:${field}`] = value;
  }
  if (sets.length === 0) return current;

  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: meetingKey(chapterId, date),
      UpdateExpression: `SET ${sets.join(", ")}`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
      ConditionExpression: "attribute_exists(PK)",
      ReturnValues: "ALL_NEW",
    }),
  );
  return withDefaultStatus(result.Attributes as Meeting);
}

// The Leader/Admin "move this meeting to another date" edit (handler.ts's
// PUT .../meetings/{date} with a new `date`). A meeting is keyed by its
// date, so this is a new item on the new date - same details plus the
// edits, source "manual" since it's no longer the recurrence's - and the
// old date's item is kept but marked canceled with `movedTo`, which also
// stops the recurrence from regenerating that date and lets a stale link
// point on. Stored RSVPs come along (Facilitators count automatically).
// Refuses a past or occupied target date: a live stored meeting, or a
// date the recurrence already produces.
export async function moveMeeting(
  chapterId: string,
  fromDate: string,
  toDate: string,
  edits: MeetingEdits,
  now = new Date(),
): Promise<Meeting> {
  const today = now.toISOString().slice(0, 10);
  if (toDate < today) throw new Error("Pick a date that hasn't passed yet");

  const current = await ensureMeeting(chapterId, fromDate);
  if (current.status === "canceled") throw new Error("This meeting has been canceled");

  const [atTarget, recurrence] = await Promise.all([
    getMeeting(chapterId, toDate),
    getRecurrence(chapterId),
  ]);
  const targetLive = atTarget
    ? withDefaultStatus(atTarget).status !== "canceled"
    : Boolean(recurrence && matchesRecurrence(recurrence, toDate));
  if (targetLive) throw new Error(`There's already a meeting on ${toDate}`);

  const moved = await putMeeting(
    chapterId,
    toDate,
    {
      time: edits.time ?? current.time,
      address: edits.address ?? current.address,
      source: "manual",
      topic: edits.topic !== undefined ? edits.topic : current.topic,
      instructions: edits.instructions !== undefined ? edits.instructions : current.instructions,
      imageUrl: edits.imageUrl !== undefined ? edits.imageUrl : current.imageUrl,
      rsvpSettings: edits.rsvpSettings !== undefined ? edits.rsvpSettings : current.rsvpSettings,
    },
    { replace: Boolean(atTarget) },
  );

  const rsvps = await storedRsvps(chapterId, fromDate);
  for (const r of rsvps) {
    await ddb.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: { ...r, date: toDate, ...rsvpKey(chapterId, toDate, r.userId) },
      }),
    );
  }

  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: meetingKey(chapterId, fromDate),
      UpdateExpression: "SET #status = :canceled, movedTo = :to",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":canceled": "canceled", ":to": toDate },
    }),
  );
  return moved;
}

export async function createManualMeeting(
  chapterId: string,
  date: string,
  time: string,
  address: string,
  topic?: string,
  instructions?: string | null,
  rsvpSettings?: RsvpSettings | null,
): Promise<Meeting> {
  const existing = await getMeeting(chapterId, date);
  // A canceled meeting isn't happening - it shouldn't permanently block
  // scheduling a new one on the same date, so only a live (non-canceled)
  // meeting is a real conflict. replace: true when one exists so this
  // overwrites the canceled item outright, instead of putMeeting's default
  // create-if-absent guard silently handing the canceled item back.
  if (existing && existing.status !== "canceled") {
    throw new Error(`A meeting already exists for ${chapterId} on ${date}`);
  }
  return putMeeting(
    chapterId,
    date,
    { time, address, source: "manual", topic, instructions, rsvpSettings },
    { replace: Boolean(existing) },
  );
}

// Materializes a virtual recurring occurrence into a real item the first
// time anyone RSVPs, a Leader reports on it, or a Leader edits its time/
// address (updateMeetingDetails below) - see occurrences.ts's header
// comment. This stays the single place that decides whether a date is a
// valid meeting (manual item already there, or matches the active
// recurrence).
export async function ensureMeeting(chapterId: string, date: string): Promise<Meeting> {
  const existing = await getMeeting(chapterId, date);
  if (existing) return existing;

  const recurrence = await getRecurrence(chapterId);
  if (recurrence && matchesRecurrence(recurrence, date)) {
    return putMeeting(chapterId, date, {
      time: recurrence.time,
      address: recurrence.address,
      source: "recurring",
      instructions: recurrence.instructions,
    });
  }

  throw new Error(`No meeting scheduled for chapter ${chapterId} on ${date}`);
}

// 30 weeks: far enough out for Facilitators to set venues and cancel dates
// in advance, and for members to RSVP early.
const DEFAULT_DAYS_AHEAD = 30 * 7;

// Merges materialized meetings with not-yet-materialized recurring
// occurrences, sorted soonest-first. A date only ever appears once, even
// though it may be backed by either a real item or a virtual one.
export async function listUpcomingMeetings(
  chapterId: string,
  timeZone: string,
  daysAhead = DEFAULT_DAYS_AHEAD,
  now = new Date(),
): Promise<MeetingOrVirtual[]> {
  // The chapter's own local calendar date, not the server's UTC one - a
  // chapter well ahead of UTC can already be "tomorrow" there, one well
  // behind can still be "yesterday" (localDateIn's own comment). Used
  // below as a generation floor, not to decide whether any specific
  // meeting has started - hasMeetingStarted does that precisely.
  const today = localDateIn(timeZone, now);
  const cutoff = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      FilterExpression: "attribute_exists(#src)",
      ExpressionAttributeNames: { "#src": "source" },
      ExpressionAttributeValues: { ":pk": chapterPk(chapterId), ":prefix": "MEETING#" },
    }),
  );
  // Canceled meetings are excluded here (not just filtered client-side) -
  // this is what "no longer appears for members" actually means: nobody
  // browsing a chapter's upcoming meetings sees it, though it's still
  // directly reachable at its own URL (getMeetingOrVirtual/getMeeting
  // don't filter it - see Meeting.status's comment). "Upcoming" means the
  // meeting's real start instant (date+time, in the chapter's own
  // timezone) hasn't passed yet - not just that its calendar date hasn't.
  const materialized = ((result.Items ?? []) as Meeting[])
    .filter((m) => !hasMeetingStarted(m.date, m.time, timeZone, now))
    .map(withDefaultStatus)
    .filter((m) => m.status !== "canceled");
  // A canceled date still counts as "materialized" for this purpose - the
  // recurrence's virtual occurrence for that date must stay suppressed,
  // not reappear once its real item is excluded above.
  const materializedDates = new Set(
    ((result.Items ?? []) as Meeting[])
      .filter((m) => !hasMeetingStarted(m.date, m.time, timeZone, now))
      .map((m) => m.date),
  );

  const recurrence = await getRecurrence(chapterId);
  // nextRecurringDates takes a *count* of occurrences, not a day window,
  // so "daysAhead" has to become a count here - generous enough to reach
  // the cutoff even for the densest (weekly) cadence, then filtered back
  // down to the actual cutoff date below. A fixed count alone (the old
  // approach) doesn't translate to a fixed calendar window once cadence
  // varies: 30 occurrences of a monthly (every 4 weeks) rule would reach
  // 120 weeks out, not 30.
  const maxOccurrences = Math.ceil(daysAhead / 7) + 1;
  const virtual = recurrence
    ? nextRecurringDates(recurrence, maxOccurrences, new Date(today))
        .filter(
          (date) =>
            date <= cutoff &&
            !materializedDates.has(date) &&
            !hasMeetingStarted(date, recurrence.time, timeZone, now),
        )
        .map(
          (date) =>
            ({
              chapterId,
              date,
              time: recurrence.time,
              address: recurrence.address,
              instructions: recurrence.instructions ?? null,
              source: "recurring" as const,
              materialized: false as const,
              status: "scheduled" as const,
            }) satisfies MeetingOrVirtual,
        )
    : [];

  return [...materialized.map((m) => ({ ...m, materialized: true as const })), ...virtual].sort(
    (a, b) => a.date.localeCompare(b.date),
  );
}

const DEFAULT_PAST_LIMIT = 20;

// Most-recent-first past meetings for this chapter, for members to rate
// (ChapterChat.tsx's PastMeetingsPanel) - unlike listUpcomingMeetings,
// there's no virtual/recurring reconciliation here: a recurring occurrence
// nobody ever RSVP'd or reported on was never materialized, so there's no
// item and genuinely nothing to show or review for it.
export async function listPastMeetings(
  chapterId: string,
  timeZone: string,
  limit = DEFAULT_PAST_LIMIT,
  now = new Date(),
): Promise<Meeting[]> {
  // Precisely "has this meeting's real start instant passed" needs each
  // item's own date+time, which a DynamoDB-side date filter can't express -
  // so unlike the old date-string FilterExpression, this fetches every
  // materialized meeting in the chapter (same approach
  // listUpcomingMeetings already uses) and decides past-ness in JS. No
  // extra DynamoDB cost either way: a FilterExpression is applied after
  // the read, not before it, so it was never saving RCUs - only shrinking
  // what crossed the wire, and the slice(0, limit) below does that anyway.
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      FilterExpression: "attribute_exists(#src)",
      ExpressionAttributeNames: { "#src": "source" },
      ExpressionAttributeValues: { ":pk": chapterPk(chapterId), ":prefix": "MEETING#" },
    }),
  );
  return ((result.Items ?? []) as Meeting[])
    .map(withDefaultStatus)
    .filter((m) => m.status !== "canceled" && hasMeetingStarted(m.date, m.time, timeZone, now))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit);
}

const DEFAULT_PENDING_REPORT_DAYS = 14;

// Meetings in the last `days` days (before today) that a Leader still
// owes a report on - no attendanceCount or no group photo yet (Home.tsx's
// "Pending meeting reports", via handler.ts's GET /me/pending-reports).
// Unlike listPastMeetings, this includes recurring occurrences that were
// never materialized: nobody RSVP'd in the app, but the meeting still
// happened and still needs reporting (reportAttendance materializes it).
// Occurrences before the rule's startDate are skipped, so a recurrence
// set up last week doesn't backfill "pending" dates from before it
// existed. Canceled meetings are never pending.
export async function listPendingReports(
  chapterId: string,
  timeZone: string,
  days = DEFAULT_PENDING_REPORT_DAYS,
  now = new Date(),
): Promise<MeetingOrVirtual[]> {
  const today = localDateIn(timeZone, now);
  const cutoff = localDateIn(timeZone, new Date(now.getTime() - days * 24 * 60 * 60 * 1000));
  // "Pending" is decided on the real start instant below (startMs), but
  // DynamoDB's KeyCondition only takes calendar-date bounds - widened by a
  // day on each side so a chapter whose local today/cutoff (just computed
  // above) lands on the other side of a UTC day boundary from the
  // server's own clock never gets clipped out of the query entirely.
  const queryFrom = new Date(Date.parse(`${cutoff}T00:00:00Z`) - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const queryTo = new Date(Date.parse(`${today}T00:00:00Z`) + 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const [result, recurrence] = await Promise.all([
    ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
        FilterExpression: "attribute_exists(#src)",
        ExpressionAttributeNames: { "#src": "source" },
        ExpressionAttributeValues: {
          ":pk": chapterPk(chapterId),
          ":from": `MEETING#${queryFrom}`,
          ":to": `MEETING#${queryTo}`,
        },
      }),
    ),
    getRecurrence(chapterId),
  ]);
  // Both conditions "pending" actually means: already started, and within
  // the last `days` days of it - the widened DynamoDB bounds above are
  // deliberately loose, so this is what narrows back down precisely.
  function isPendingWindow(date: string, time: string): boolean {
    const startMs = zonedTimeToUtc(date, time, timeZone).getTime();
    return startMs <= now.getTime() && startMs >= now.getTime() - days * 24 * 60 * 60 * 1000;
  }

  const stored = ((result.Items ?? []) as Meeting[])
    .filter((m) => isPendingWindow(m.date, m.time))
    .map(withDefaultStatus);
  const storedDates = new Set(stored.map((m) => m.date));

  const virtual = recurrence
    ? nextRecurringDates(recurrence, Math.ceil(days / 7) + 1, new Date(cutoff))
        .filter(
          (date) =>
            isPendingWindow(date, recurrence.time) &&
            !storedDates.has(date) &&
            (!recurrence.startDate || date >= recurrence.startDate),
        )
        .map((date): VirtualMeeting => ({
          chapterId,
          date,
          time: recurrence.time,
          address: recurrence.address,
          instructions: recurrence.instructions ?? null,
          source: "recurring",
          materialized: false,
          status: "scheduled",
        }))
    : [];

  return [
    ...stored
      // The group photo is optional - only a missing attendance count
      // keeps a meeting pending.
      .filter((m) => m.status !== "canceled" && m.attendanceCount === null)
      .map((m) => ({ ...m, materialized: true as const })),
    ...virtual,
  ].sort((a, b) => b.date.localeCompare(a.date));
}

export async function rsvp(chapterId: string, date: string, userId: string): Promise<void> {
  await ensureMeeting(chapterId, date);
  const entry: Rsvp = { chapterId, date, userId, rsvpAt: new Date().toISOString() };
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...entry, ...rsvpKey(chapterId, date, userId) },
    }),
  );
}

// Facilitators (role "leader") always count as attending every meeting of
// the group they facilitate - computed here on read rather than written
// as RSVP rows, so it covers recurring occurrences nobody's materialized
// yet and stays right when someone is appointed or removed. getRsvp,
// listRsvps and countRsvps below all fold them in, which is what makes
// every caller (meeting lists, Home/My Meetings, reminders, change/cancel
// notifications, the RSVP list) treat them as RSVP'd. Cached briefly per
// Lambda container: one meetings page asks about the same chapter once
// per meeting. membership-repo.ts's setRole/leaveChapter clear it.
const LEADER_CACHE_MS = 10_000;
const leaderCache = new Map<string, { at: number; ids: Promise<string[]> }>();

export function clearLeaderCache(chapterId?: string): void {
  if (chapterId) leaderCache.delete(chapterId);
  else leaderCache.clear();
}

function leaderIds(chapterId: string): Promise<string[]> {
  const cached = leaderCache.get(chapterId);
  if (cached && Date.now() - cached.at < LEADER_CACHE_MS) return cached.ids;
  const ids = (async () => {
    // Paginated: the filter runs after the read, so a big roster (up to
    // ~5,000 members) can span several 1MB pages even though only a
    // handful of rows are leaders.
    const found: string[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const page = await ddb.send(
        new QueryCommand({
          TableName: TABLE_NAME,
          KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
          FilterExpression: "#role = :leader",
          ExpressionAttributeNames: { "#role": "role" },
          ExpressionAttributeValues: {
            ":pk": chapterPk(chapterId),
            ":prefix": "MEMBER#",
            ":leader": "leader",
          },
          ProjectionExpression: "userId",
          ExclusiveStartKey: start,
        }),
      );
      found.push(...((page.Items ?? []) as { userId: string }[]).map((m) => m.userId));
      start = page.LastEvaluatedKey;
    } while (start);
    return found;
  })();
  // A failed lookup isn't cached - the next call retries.
  ids.catch(() => leaderCache.delete(chapterId));
  leaderCache.set(chapterId, { at: Date.now(), ids });
  return ids;
}

/** The group's Facilitators' ids - cached briefly, see leaderIds above. */
export function listLeaderIds(chapterId: string): Promise<string[]> {
  return leaderIds(chapterId);
}

export interface MeetingSiblings {
  /** Stored RSVPs only - a Facilitator's implicit one isn't an item (siblings.ts folds those in). */
  rsvps: Rsvp[];
  declines: RsvpDecline[];
  waitlist: WaitlistEntry[];
  reviews: MeetingReview[];
  dismissedReviews: Array<{ date: string; userId: string }>;
}

// Everything stored beside the meetings from fromDate to toDate (both
// inclusive) in one Query: RSVPs, "not going" answers, waitlist entries,
// reviews and dismissed review nudges - instead of the several Gets per
// meeting that GET .../meetings, .../meetings/past and /me/pending-reviews
// each used to make per row. Check-ins are skipped (the check-in screen
// reads one date). The sort key shapes are the ones in this file's header
// and rsvp-tracking.ts/reviews-repo.ts: MEETING#<date>#<KIND>#<userId>.
export async function listMeetingSiblingsInRange(
  chapterId: string,
  fromDate: string,
  toDate: string,
): Promise<MeetingSiblings> {
  const out: MeetingSiblings = {
    rsvps: [],
    declines: [],
    waitlist: [],
    reviews: [],
    dismissedReviews: [],
  };
  let start: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
        ExpressionAttributeValues: {
          ":pk": chapterPk(chapterId),
          // "MEETING#<from>#" sorts after the meeting item itself and
          // before its siblings; "~" sorts after every sibling kind.
          ":from": `MEETING#${fromDate}#`,
          ":to": `MEETING#${toDate}#~`,
        },
        ExclusiveStartKey: start,
      }),
    );
    for (const item of (page.Items ?? []) as Array<Record<string, unknown> & { SK: string }>) {
      const [, date, kind] = item.SK.split("#");
      const { PK: _pk, SK: _sk, ...rest } = item;
      switch (kind) {
        case "RSVP":
          out.rsvps.push(rest as unknown as Rsvp);
          break;
        case "DECLINE":
          out.declines.push(rest as unknown as RsvpDecline);
          break;
        case "WAITLIST":
          out.waitlist.push(rest as unknown as WaitlistEntry);
          break;
        case "REVIEW":
          out.reviews.push(rest as unknown as MeetingReview);
          break;
        case "REVIEW_DISMISSED":
          out.dismissedReviews.push({ date, userId: String(rest.userId) });
          break;
      }
    }
    start = page.LastEvaluatedKey;
  } while (start);
  return out;
}

// Members who RSVP'd themselves, Facilitators left out - what a meeting's
// capacity (RsvpSettings.capacity) counts.
export async function listGoingMemberRsvps(chapterId: string, date: string): Promise<Rsvp[]> {
  const [stored, leaders] = await Promise.all([storedRsvps(chapterId, date), leaderIds(chapterId)]);
  return stored.filter((r) => !leaders.includes(r.userId));
}

export async function markCheckInFinished(chapterId: string, date: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: meetingKey(chapterId, date),
      UpdateExpression: "SET checkInFinishedAt = :now",
      ExpressionAttributeValues: { ":now": new Date().toISOString() },
      ConditionExpression: "attribute_exists(PK)",
    }),
  );
}

async function storedRsvps(chapterId: string, date: string): Promise<Rsvp[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: {
        ":pk": chapterPk(chapterId),
        ":prefix": `MEETING#${date}#RSVP#`,
      },
    }),
  );
  return (result.Items ?? []) as Rsvp[];
}

export async function getRsvp(
  chapterId: string,
  date: string,
  userId: string,
): Promise<Rsvp | undefined> {
  const [result, leaders] = await Promise.all([
    ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: rsvpKey(chapterId, date, userId) })),
    leaderIds(chapterId),
  ]);
  const stored = result.Item as Rsvp | undefined;
  if (!leaders.includes(userId)) return stored;
  return { chapterId, date, userId, rsvpAt: stored?.rsvpAt ?? "", facilitator: true };
}

// Only removes a stored RSVP - a Facilitator still counts as attending
// (see leaderIds above); the web app doesn't offer them Withdraw.
export async function cancelRsvp(chapterId: string, date: string, userId: string): Promise<void> {
  await ddb.send(
    new DeleteCommand({ TableName: TABLE_NAME, Key: rsvpKey(chapterId, date, userId) }),
  );
}

// Stored RSVPs plus the group's Facilitators (facilitator: true), each
// person once.
export async function listRsvps(chapterId: string, date: string): Promise<Rsvp[]> {
  const [stored, leaders] = await Promise.all([storedRsvps(chapterId, date), leaderIds(chapterId)]);
  const leaderSet = new Set(leaders);
  const storedIds = new Set(stored.map((r) => r.userId));
  return [
    ...stored.map((r) => (leaderSet.has(r.userId) ? { ...r, facilitator: true } : r)),
    ...leaders
      .filter((id) => !storedIds.has(id))
      .map((userId) => ({ chapterId, date, userId, rsvpAt: "", facilitator: true })),
  ];
}

// Shown to everyone (members and pre-join previewers alike) without
// exposing who RSVP'd - that list stays Leader/Admin-only via listRsvps.
// Counts listRsvps' people (stored RSVPs plus Facilitators, each once),
// which needs the RSVP items rather than a bare Select: "COUNT" - fine
// at a meeting's scale.
export async function countRsvps(chapterId: string, date: string): Promise<number> {
  return (await listRsvps(chapterId, date)).length;
}

export interface AttendanceReport {
  attendanceCount: number;
  photoUrl?: string;
}

// RSVP counts are known to be unreliable (SPEC.md's Meetings section), so
// this is a separate, Leader-reported figure - recorded after the fact,
// possibly for a recurring occurrence nobody had RSVP'd to yet.
export async function reportAttendance(
  chapterId: string,
  date: string,
  report: AttendanceReport,
): Promise<Meeting> {
  await ensureMeeting(chapterId, date);

  const names = ["#count = :count"];
  const values: Record<string, unknown> = { ":count": report.attendanceCount };
  if (report.photoUrl !== undefined) {
    names.push("photoUrl = :photoUrl");
    values[":photoUrl"] = report.photoUrl;
  }

  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: meetingKey(chapterId, date),
      UpdateExpression: `SET ${names.join(", ")}`,
      ExpressionAttributeNames: { "#count": "attendanceCount" },
      ExpressionAttributeValues: values,
      ReturnValues: "ALL_NEW",
    }),
  );
  return result.Attributes as Meeting;
}
