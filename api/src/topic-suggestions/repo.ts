import { randomUUID } from "node:crypto";
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { TopicSuggestion } from "../types.js";

// PK=TOPIC_SUGGESTIONS, SK=<id> - one partition, like topic-catalog/repo.ts's
// TOPIC_CATALOG: a review queue an Admin works through, not user-generated
// content at real scale.
function key(id: string) {
  return { PK: "TOPIC_SUGGESTIONS", SK: id };
}

export async function createSuggestion(input: {
  name: string;
  description: string;
  jumpOffQuestions: string | null;
  suggestedBy: string;
  suggestedByName: string;
}): Promise<TopicSuggestion> {
  const suggestion: TopicSuggestion = {
    id: randomUUID(),
    name: input.name,
    description: input.description,
    jumpOffQuestions: input.jumpOffQuestions,
    suggestedBy: input.suggestedBy,
    suggestedByName: input.suggestedByName,
    status: "pending",
    approvedSlug: null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedBy: null,
  };
  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: { ...suggestion, ...key(suggestion.id) } }));
  return suggestion;
}

export async function getSuggestion(id: string): Promise<TopicSuggestion | undefined> {
  const result = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: key(id) }));
  return result.Item as TopicSuggestion | undefined;
}

// Newest-first - an Admin working the queue cares about what just came in,
// same ordering as PastMeetingsPanel.tsx's meetings.
export async function listSuggestions(): Promise<TopicSuggestion[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "TOPIC_SUGGESTIONS" },
    }),
  );
  return ((result.Items ?? []) as TopicSuggestion[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function decideSuggestion(
  id: string,
  status: "approved" | "rejected",
  decidedBy: string,
  approvedSlug: string | null = null,
): Promise<TopicSuggestion> {
  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(id),
      UpdateExpression: "SET #status = :status, decidedAt = :decidedAt, decidedBy = :decidedBy, approvedSlug = :slug",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: {
        ":status": status,
        ":decidedAt": new Date().toISOString(),
        ":decidedBy": decidedBy,
        ":slug": approvedSlug,
      },
      ConditionExpression: "attribute_exists(PK)",
      ReturnValues: "ALL_NEW",
    }),
  );
  return result.Attributes as TopicSuggestion;
}
