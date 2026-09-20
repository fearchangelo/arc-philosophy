import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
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
  description: string | null = null,
  jumpOffQuestions: string | null = null,
): Promise<WeeklyTopic> {
  const topic: WeeklyTopic = {
    weekId,
    imageUrl,
    text,
    description,
    jumpOffQuestions,
    publishedBy,
    publishedAt: new Date().toISOString(),
  };
  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: { ...topic, ...globalKey(weekId) } }));
  return topic;
}

export async function getGlobalTopic(weekId: string): Promise<WeeklyTopic | undefined> {
  const result = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: globalKey(weekId) }));
  return result.Item as WeeklyTopic | undefined;
}

export async function setChapterOverride(
  chapterId: string,
  weekId: string,
  imageUrl: string,
  text: string,
  setBy: string,
  description: string | null = null,
  jumpOffQuestions: string | null = null,
): Promise<TopicOverride> {
  const override: TopicOverride = {
    chapterId,
    weekId,
    imageUrl,
    text,
    description,
    jumpOffQuestions,
    setBy,
    setAt: new Date().toISOString(),
  };
  await ddb.send(
    new PutCommand({ TableName: TABLE_NAME, Item: { ...override, ...overrideKey(chapterId, weekId) } }),
  );
  return override;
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

export async function getEffectiveTopic(
  chapterId: string,
  weekId: string,
): Promise<EffectiveTopic | undefined> {
  const override = await getChapterOverride(chapterId, weekId);
  if (override) {
    return {
      weekId,
      imageUrl: override.imageUrl,
      text: override.text,
      description: override.description ?? null,
      jumpOffQuestions: override.jumpOffQuestions ?? null,
      source: "override",
    };
  }
  const global = await getGlobalTopic(weekId);
  if (global) {
    return {
      weekId,
      imageUrl: global.imageUrl,
      text: global.text,
      description: global.description ?? null,
      jumpOffQuestions: global.jumpOffQuestions ?? null,
      source: "global",
    };
  }
  return undefined;
}
