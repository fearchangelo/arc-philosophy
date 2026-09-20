import { GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { TopicCatalogEntry } from "../types.js";

// PK=TOPIC_CATALOG, SK=<slug> - one partition for the whole library. This
// is a reference table (dozens to low hundreds of entries at most, curated
// by Admins), not user-generated content at scale, so a single partition
// queried in full is the right amount of complexity - no pagination.
function key(slug: string) {
  return { PK: "TOPIC_CATALOG", SK: slug };
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export async function createTopic(
  name: string,
  description: string,
  imageUrl: string | null = null,
  jumpOffQuestions: string | null = null,
): Promise<TopicCatalogEntry> {
  const slug = slugify(name);
  if (!slug) throw new Error("Topic name must contain at least one letter or number");

  const entry: TopicCatalogEntry = {
    slug,
    name,
    description,
    imageUrl,
    jumpOffQuestions,
    createdAt: new Date().toISOString(),
  };
  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: { ...entry, ...key(slug) } }));
  return entry;
}

export async function getTopic(slug: string): Promise<TopicCatalogEntry | undefined> {
  const result = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: key(slug) }));
  return result.Item as TopicCatalogEntry | undefined;
}

export async function listTopics(): Promise<TopicCatalogEntry[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "TOPIC_CATALOG" },
    }),
  );
  const entries = (result.Items ?? []) as TopicCatalogEntry[];
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}
