import {
  BatchGetCommand,
  type BatchGetCommandOutput,
  GetCommand,
  PutCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { EffectiveTopic, TopicOverride, WeeklyTopic } from "../types.js";

// Single-table key shapes (see docs/PLAN.md's Stack section):
//   PK=TOPIC#GLOBAL,   SK=<weekId>              -> WeeklyTopic
//   PK=CHAPTER#<id>,   SK=TOPIC_OVERRIDE#<weekId> -> TopicOverride
// Publishing the global topic is an Admin-initiated action (SPEC.md's
// Weekly Topic section), not a cron trigger - see week.ts for how weekId
// is computed from "now" at call time.

function globalKey(weekId: string) {
  return { PK: "TOPIC#GLOBAL", SK: weekId };
}

function overrideKey(chapterId: string, weekId: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: `TOPIC_OVERRIDE#${weekId}` };
}

export async function publishGlobalTopic(
  weekId: string,
  imageUrl: string,
  text: string,
  publishedBy: string,
  jumpOffQuestions: string | null = null,
): Promise<WeeklyTopic> {
  const topic: WeeklyTopic = {
    weekId,
    imageUrl,
    text,
    jumpOffQuestions,
    publishedBy,
    publishedAt: new Date().toISOString(),
  };
  await ddb.send(
    new PutCommand({ TableName: TABLE_NAME, Item: { ...topic, ...globalKey(weekId) } }),
  );
  return topic;
}

export async function getGlobalTopic(weekId: string): Promise<WeeklyTopic | undefined> {
  const result = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: globalKey(weekId) }));
  return result.Item as WeeklyTopic | undefined;
}

// Every weekly topic ever published - one item/week since launch, so
// unlike meetings.listMeetingsInRange this is small and bounded, cheap to
// fetch in full. Used by handler.ts's GET /topic-catalog to work out each
// catalog entry's last-featured date (topicCatalog.ts has no reverse
// index of its own back to WeeklyTopic, which only snapshots the text,
// not a slug - matched by name the same way a meeting's own topic
// resolves against the catalog).
export async function listGlobalTopics(): Promise<WeeklyTopic[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "TOPIC#GLOBAL" },
    }),
  );
  return (result.Items ?? []) as WeeklyTopic[];
}

export async function getChapterOverride(
  chapterId: string,
  weekId: string,
): Promise<TopicOverride | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: overrideKey(chapterId, weekId) }),
  );
  return result.Item as TopicOverride | undefined;
}

// An Admin publishing the weekly topic to selected groups only (handler.ts's
// POST /admin/weekly-topic with chapterIds) - stored as that group's
// override for the week, which getEffectiveTopic already prefers over the
// global topic. That's what lets two different topics run the same week.
export async function setChapterOverride(
  chapterId: string,
  weekId: string,
  imageUrl: string,
  text: string,
  setBy: string,
  jumpOffQuestions: string | null = null,
): Promise<TopicOverride> {
  const override: TopicOverride = {
    chapterId,
    weekId,
    imageUrl,
    text,
    jumpOffQuestions,
    setBy,
    setAt: new Date().toISOString(),
  };
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...override, ...overrideKey(chapterId, weekId) },
    }),
  );
  return override;
}

// One week's overrides for many chapters at once, keyed by chapterId -
// BatchGet in chunks of 100 (DynamoDB's per-call cap) rather than one Get
// per chapter, for handler.ts's GET /admin/meetings.
export async function getChapterOverrides(
  chapterIds: string[],
  weekId: string,
): Promise<Map<string, TopicOverride>> {
  const found = new Map<string, TopicOverride>();
  const unique = [...new Set(chapterIds)];
  for (let i = 0; i < unique.length; i += 100) {
    let keys: Record<string, unknown>[] | undefined = unique
      .slice(i, i + 100)
      .map((id) => overrideKey(id, weekId));
    while (keys && keys.length > 0) {
      const result: BatchGetCommandOutput = await ddb.send(
        new BatchGetCommand({ RequestItems: { [TABLE_NAME]: { Keys: keys } } }),
      );
      for (const item of result.Responses?.[TABLE_NAME] ?? []) {
        const o = item as TopicOverride;
        found.set(o.chapterId, o);
      }
      keys = result.UnprocessedKeys?.[TABLE_NAME]?.Keys;
    }
  }
  return found;
}

function toEffective(
  override: TopicOverride | undefined,
  global: WeeklyTopic | undefined,
): EffectiveTopic | undefined {
  const topic = override ?? global;
  if (!topic) return undefined;
  return {
    weekId: topic.weekId,
    imageUrl: topic.imageUrl,
    text: topic.text,
    jumpOffQuestions: topic.jumpOffQuestions ?? null,
    source: override ? "override" : "global",
  };
}

export async function getEffectiveTopic(
  chapterId: string,
  weekId: string,
): Promise<EffectiveTopic | undefined> {
  const override = await getChapterOverride(chapterId, weekId);
  return toEffective(override, override ? undefined : await getGlobalTopic(weekId));
}

// The same for every week from fromWeek to toWeek, keyed by weekId (weeks
// with no topic are absent) - two range Queries however many weeks, for a
// group's 30-week meetings list. Week ids sort as text ("2026-W52" <
// "2027-W01").
export async function getEffectiveTopicsInRange(
  chapterId: string,
  fromWeek: string,
  toWeek: string,
): Promise<Map<string, EffectiveTopic>> {
  const range = async <T>(pk: string, from: string, to: string): Promise<T[]> => {
    const result = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
        ExpressionAttributeValues: { ":pk": pk, ":from": from, ":to": to },
      }),
    );
    return (result.Items ?? []) as T[];
  };
  const first = overrideKey(chapterId, fromWeek);
  const [overrides, globals] = await Promise.all([
    range<TopicOverride>(first.PK, first.SK, overrideKey(chapterId, toWeek).SK),
    range<WeeklyTopic>(globalKey(fromWeek).PK, fromWeek, toWeek),
  ]);
  const found = new Map<string, EffectiveTopic>();
  for (const g of globals) found.set(g.weekId, toEffective(undefined, g)!);
  for (const o of overrides) found.set(o.weekId, toEffective(o, undefined)!);
  return found;
}
