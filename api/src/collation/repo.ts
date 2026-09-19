import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { listMeetingsInRange } from "../meetings/repo.js";
import { isoWeekId } from "../topics/week.js";

export interface CollationPhoto {
  chapterId: string;
  date: string;
  photoUrl: string;
}

export interface Collation {
  weekId: string;
  photos: CollationPhoto[];
  generatedAt: string;
}

// PK=COLLATION, SK=<weekId> - see docs/PLAN.md's Stack section: this is
// the one true EventBridge-scheduled job (infra/lib/constructs/collation-
// job.ts runs it weekly), though an Admin can also regenerate on demand
// (SPEC.md: "the admin can generate a weekly collation").
function key(weekId: string) {
  return { PK: "COLLATION", SK: weekId };
}

const DAY_MS = 24 * 60 * 60 * 1000;

// The week is identified by its Monday..Sunday span in UTC, derived from
// `now` the same way week.ts's isoWeekId anchors to the ISO week's
// Thursday - see that file for why this trick avoids a date library.
function weekRange(now: Date): { weekId: string; fromDate: string; toDate: string } {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const isoDayOfWeek = d.getUTCDay() || 7;
  const monday = new Date(d.getTime() - (isoDayOfWeek - 1) * DAY_MS);
  const sunday = new Date(monday.getTime() + 6 * DAY_MS);
  return {
    weekId: isoWeekId(now),
    fromDate: monday.toISOString().slice(0, 10),
    toDate: sunday.toISOString().slice(0, 10),
  };
}

export async function generateCollation(now = new Date()): Promise<Collation> {
  const { weekId, fromDate, toDate } = weekRange(now);
  const meetings = await listMeetingsInRange(fromDate, toDate);

  const photos: CollationPhoto[] = meetings
    .filter((m): m is typeof m & { photoUrl: string } => m.photoUrl !== null)
    .map((m) => ({ chapterId: m.chapterId, date: m.date, photoUrl: m.photoUrl }));

  const collation: Collation = { weekId, photos, generatedAt: new Date().toISOString() };
  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: { ...collation, ...key(weekId) } }));
  return collation;
}

export async function getCollation(weekId: string): Promise<Collation | undefined> {
  const result = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: key(weekId) }));
  return result.Item as Collation | undefined;
}
