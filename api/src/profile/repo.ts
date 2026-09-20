import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { UserProfile } from "../types.js";

// PK=USER#<userId>, SK=PROFILE - the one entity in this table keyed by
// user rather than by chapter, since a profile is chapter-independent.
function key(userId: string) {
  return { PK: `USER#${userId}`, SK: "PROFILE" };
}

export async function getProfile(userId: string): Promise<UserProfile | undefined> {
  const result = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: key(userId) }));
  return result.Item as UserProfile | undefined;
}

export interface ProfileEdits {
  displayName?: string;
  profilePictureUrl?: string;
}

// Plain UpdateCommand with no ConditionExpression - creates the profile
// item on its first edit rather than requiring a separate "create"
// step, since every user is expected to eventually have at most one.
export async function setProfile(userId: string, edits: ProfileEdits): Promise<UserProfile> {
  const sets: string[] = [];
  const values: Record<string, unknown> = {};
  if (edits.displayName !== undefined) {
    sets.push("displayName = :displayName");
    values[":displayName"] = edits.displayName;
  }
  if (edits.profilePictureUrl !== undefined) {
    sets.push("profilePictureUrl = :profilePictureUrl");
    values[":profilePictureUrl"] = edits.profilePictureUrl;
  }
  if (sets.length === 0) return (await getProfile(userId)) ?? { userId };

  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: `SET ${sets.join(", ")}`,
      ExpressionAttributeValues: values,
      ReturnValues: "ALL_NEW",
    }),
  );
  return result.Attributes as UserProfile;
}
