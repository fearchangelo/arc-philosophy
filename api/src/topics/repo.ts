import { GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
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
      jumpOffQuestions: global.jumpOffQuestions ?? null,
      source: "global",
    };
  }
  return undefined;
}
