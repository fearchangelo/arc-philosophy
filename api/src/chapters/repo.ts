import { randomUUID } from "node:crypto";
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { distanceKm } from "./distance.js";
import type { Chapter, ChapterMode, ChapterStatus, ChapterSummary } from "../types.js";

// Single-table key shapes (see docs/PLAN.md's Stack section):
//   PK=CHAPTER#<id>,  SK=METADATA         -> full Chapter record
//   PK=CHAPTERS,      SK=CHAPTER#<id>     -> denormalized directory entry,
//     queried instead of scanning the whole table (which also holds chat
//     messages and audit log entries) to list chapters.
// Both copies are written in one transaction so they can't drift apart.

function metadataKey(chapterId: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: "METADATA" };
}

function directoryKey(chapterId: string) {
  return { PK: "CHAPTERS", SK: `CHAPTER#${chapterId}` };
}

export type NewChapter = Omit<
  Chapter,
  | "id"
  | "mode"
  | "createdAt"
  | "memberCount"
  | "status"
  | "defaultMeetingAddress"
  | "meetingInstructions"
  | "description"
  | "stateProvince"
  | "donationUrl"
>;

export async function createChapter(input: NewChapter): Promise<Chapter> {
  const chapter: Chapter = {
    ...input,
    id: randomUUID(),
    mode: "open",
    createdAt: new Date().toISOString(),
    memberCount: 0,
    status: "active",
    defaultMeetingAddress: null,
    meetingInstructions: null,
    description: null,
    stateProvince: null,
    donationUrl: null,
  };

  const summary: ChapterSummary = {
    id: chapter.id,
    name: chapter.name,
    city: chapter.city,
    country: chapter.country,
    lat: chapter.lat,
    lng: chapter.lng,
    memberCount: chapter.memberCount,
    createdAt: chapter.createdAt,
    status: chapter.status,
  };

  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        { Put: { TableName: TABLE_NAME, Item: { ...chapter, ...metadataKey(chapter.id) } } },
        { Put: { TableName: TABLE_NAME, Item: { ...summary, ...directoryKey(chapter.id) } } },
      ],
    }),
  );

  return chapter;
}

export async function getChapter(chapterId: string): Promise<Chapter | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: metadataKey(chapterId) }),
  );
  return result.Item as Chapter | undefined;
}

// Select: "COUNT" reads only the item count, not the member items
// themselves - cheap even for the largest (up to ~5,000-member) chapters
// (see docs/PLAN.md's Non-Functional Requirements). No longer called from
// listChapters (see Chapter.memberCount) - kept for
// scripts/backfill-member-counts.ts, which uses it as the source of truth
// to initialize memberCount on chapters that predate that field.
export async function countMembers(chapterId: string): Promise<number> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `CHAPTER#${chapterId}`, ":prefix": "MEMBER#" },
      Select: "COUNT",
    }),
  );
  return result.Count ?? 0;
}

// Sorted nearest-first when `near` is given, otherwise alphabetical by name
// - see distance.ts for why this is a plain in-memory computation rather
// than a geospatial index. memberCount comes straight off the directory
// item (see Chapter.memberCount) - this used to be one extra Query per
// chapter to count MEMBER# rows, which meant a network-wide chapter list
// (currently ~75 chapters) fired ~75 parallel queries on every page load.
export async function listChapters(near?: { lat: number; lng: number }): Promise<ChapterSummary[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "CHAPTERS" },
    }),
  );
  const summaries = (result.Items ?? []) as ChapterSummary[];

  if (!near) {
    return [...summaries].sort((a, b) => a.name.localeCompare(b.name));
  }

  return summaries
    .map((chapter) => ({ ...chapter, distanceKm: distanceKm(near, chapter) }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

// Keeps both the Chapter (metadata) and directory copies of memberCount in
// sync - see the key-shape note above. Called from
// membership-repo.ts's joinChapter/leaveChapter after their own write
// succeeds, not in the same transaction: a display counter doesn't need
// the same atomicity guarantee as the membership row itself, and
// scripts/backfill-member-counts.ts is the reconciliation path for the
// rare case a count-adjust call fails independently of the membership
// write that triggered it.
export async function adjustMemberCount(chapterId: string, delta: number): Promise<void> {
  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            TableName: TABLE_NAME,
            Key: metadataKey(chapterId),
            UpdateExpression: "ADD memberCount :delta",
            ExpressionAttributeValues: { ":delta": delta },
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: directoryKey(chapterId),
            UpdateExpression: "ADD memberCount :delta",
            ExpressionAttributeValues: { ":delta": delta },
          },
        },
      ],
    }),
  );
}

export async function setChapterMode(chapterId: string, mode: ChapterMode): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: metadataKey(chapterId),
      UpdateExpression: "SET #mode = :mode",
      ExpressionAttributeNames: { "#mode": "mode" },
      ExpressionAttributeValues: { ":mode": mode },
    }),
  );
}

// Unlike setChapterMode, this updates both copies (see the key-shape note
// above) - status is part of ChapterSummary (the Chapters directory sorts
// and filters on it), while mode never was.
export async function setChapterStatus(chapterId: string, status: ChapterStatus): Promise<void> {
  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            TableName: TABLE_NAME,
            Key: metadataKey(chapterId),
            UpdateExpression: "SET #status = :status",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":status": status },
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: directoryKey(chapterId),
            UpdateExpression: "SET #status = :status",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":status": status },
          },
        },
      ],
    }),
  );
}

export type ChapterEdits = Partial<
  Pick<
    Chapter,
    | "name"
    | "city"
    | "country"
    | "language"
    | "timezone"
    | "logoUrl"
    | "groupPhotoUrl"
    | "lat"
    | "lng"
    | "defaultMeetingAddress"
    | "meetingInstructions"
    | "description"
    | "stateProvince"
    | "donationUrl"
  >
>;

// Admin-only chapter edits (SPEC.md "Admins: create and edit chapters").
// Keeps the directory copy (see the key-shape note above) in sync in the
// same transaction the metadata update runs in, so the two can't drift.
export async function updateChapter(chapterId: string, edits: ChapterEdits): Promise<Chapter> {
  const current = await getChapter(chapterId);
  if (!current) throw new Error(`Chapter ${chapterId} not found`);

  const updated: Chapter = { ...current, ...edits };
  const summary: ChapterSummary = {
    id: updated.id,
    name: updated.name,
    city: updated.city,
    country: updated.country,
    lat: updated.lat,
    lng: updated.lng,
    memberCount: updated.memberCount,
    createdAt: updated.createdAt,
    status: updated.status,
  };

  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        { Put: { TableName: TABLE_NAME, Item: { ...updated, ...metadataKey(chapterId) } } },
        { Put: { TableName: TABLE_NAME, Item: { ...summary, ...directoryKey(chapterId) } } },
      ],
    }),
  );

  return updated;
}
