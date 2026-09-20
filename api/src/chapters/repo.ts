import { randomUUID } from "node:crypto";
import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { distanceKm } from "./distance.js";
import type { Chapter, ChapterMode, ChapterSummary } from "../types.js";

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

export type NewChapter = Omit<Chapter, "id" | "mode" | "createdAt">;

export async function createChapter(input: NewChapter): Promise<Chapter> {
  const chapter: Chapter = {
    ...input,
    id: randomUUID(),
    mode: "open",
    createdAt: new Date().toISOString(),
  };

  const summary: ChapterSummary = {
    id: chapter.id,
    name: chapter.name,
    city: chapter.city,
    country: chapter.country,
    lat: chapter.lat,
    lng: chapter.lng,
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
// (see docs/PLAN.md's Non-Functional Requirements).
async function countMembers(chapterId: string): Promise<number> {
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
// than a geospatial index.
export async function listChapters(near?: { lat: number; lng: number }): Promise<ChapterSummary[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "CHAPTERS" },
    }),
  );
  const summaries = (result.Items ?? []) as ChapterSummary[];
  const withCounts = await Promise.all(
    summaries.map(async (chapter) => ({ ...chapter, memberCount: await countMembers(chapter.id) })),
  );

  if (!near) {
    return withCounts.sort((a, b) => a.name.localeCompare(b.name));
  }

  return withCounts
    .map((chapter) => ({ ...chapter, distanceKm: distanceKm(near, chapter) }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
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

export type ChapterEdits = Partial<
  Pick<
    Chapter,
    "name" | "city" | "country" | "language" | "timezone" | "logoUrl" | "groupPhotoUrl" | "lat" | "lng"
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
