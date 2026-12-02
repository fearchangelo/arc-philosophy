import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { BatchGetCommand, GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { ClientPlatform } from "../lib/client-platform.js";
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

/** Many profiles at once (100 keys per BatchGet call). */
export async function getProfiles(userIds: string[]): Promise<Map<string, UserProfile>> {
  const found = new Map<string, UserProfile>();
  const unique = [...new Set(userIds)];
  for (let i = 0; i < unique.length; i += 100) {
    let keys: Record<string, unknown>[] | undefined = unique.slice(i, i + 100).map(key);
    for (let attempt = 0; keys && keys.length > 0 && attempt < 5; attempt++) {
      const result = await ddb.send(
        new BatchGetCommand({ RequestItems: { [TABLE_NAME]: { Keys: keys } } }),
      );
      for (const item of (result.Responses?.[TABLE_NAME] ?? []) as Array<
        UserProfile & { PK: string }
      >) {
        found.set(item.PK.slice("USER#".length), item);
      }
      keys = result.UnprocessedKeys?.[TABLE_NAME]?.Keys as Record<string, unknown>[] | undefined;
    }
  }
  return found;
}

const ACTIVE_REFRESH_MS = 60 * 60 * 1000;

// See UserProfile.lastActiveAt - a write at most once an hour per user.
export async function touchLastActive(
  userId: string,
  saved: UserProfile | undefined,
): Promise<void> {
  const last = saved?.lastActiveAt ? Date.parse(saved.lastActiveAt) : 0;
  if (Date.now() - last < ACTIVE_REFRESH_MS) return;
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: "SET lastActiveAt = :now",
      ExpressionAttributeValues: { ":now": new Date().toISOString() },
    }),
  );
}

export interface ProfileEdits {
  firstName?: string;
  lastName?: string;
  email?: string;
  profilePictureUrl?: string;
  language?: string;
}

// Plain UpdateCommand with no ConditionExpression - creates the profile
// item on its first edit rather than requiring a separate "create"
// step, since every user is expected to eventually have at most one.
// displayName is derived from firstName/lastName here (not accepted as
// its own edit) so it can never drift from the two fields the
// registration form actually collects - see UserProfile.displayName's
// comment for why it's still stored rather than joined on every read.
export async function setProfile(userId: string, edits: ProfileEdits): Promise<UserProfile> {
  const sets: string[] = [];
  const values: Record<string, unknown> = {};

  if (edits.firstName !== undefined || edits.lastName !== undefined) {
    let firstName = edits.firstName;
    let lastName = edits.lastName;
    if (firstName === undefined || lastName === undefined) {
      const current = await getProfile(userId);
      firstName ??= current?.firstName ?? "";
      lastName ??= current?.lastName ?? "";
    }
    sets.push("firstName = :firstName", "lastName = :lastName", "displayName = :displayName");
    values[":firstName"] = firstName;
    values[":lastName"] = lastName;
    values[":displayName"] = [firstName, lastName].filter(Boolean).join(" ");
  }
  if (edits.email !== undefined) {
    sets.push("email = :email");
    values[":email"] = edits.email;
  }
  if (edits.profilePictureUrl !== undefined) {
    sets.push("profilePictureUrl = :profilePictureUrl");
    values[":profilePictureUrl"] = edits.profilePictureUrl;
  }
  if (edits.language !== undefined) {
    sets.push("#language = :language");
    values[":language"] = edits.language;
  }
  if (sets.length === 0) return (await getProfile(userId)) ?? { userId };

  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: `SET ${sets.join(", ")}`,
      ExpressionAttributeValues: values,
      // "language" is a DynamoDB reserved word.
      ...(edits.language !== undefined
        ? { ExpressionAttributeNames: { "#language": "language" } }
        : {}),
      ReturnValues: "ALL_NEW",
    }),
  );
  return result.Attributes as UserProfile;
}

// Records the first time this user saw the "Get Started" checklist all
// done - if_not_exists, so a repeat call (another tab, a retry) keeps the
// original time. See UserProfile.onboardingCompletedAt.
export async function markOnboardingCompleted(userId: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: "SET onboardingCompletedAt = if_not_exists(onboardingCompletedAt, :now)",
      ExpressionAttributeValues: { ":now": new Date().toISOString() },
    }),
  );
}

// The intro screens were seen - if_not_exists, like
// markOnboardingCompleted. See UserProfile.introSeenAt.
export async function markIntroSeen(userId: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: "SET introSeenAt = if_not_exists(introSeenAt, :now)",
      ExpressionAttributeValues: { ":now": new Date().toISOString() },
    }),
  );
}

// Stamps the first time this account called the API - true only for the
// call that actually set it, so a sign-up is recorded once even if
// several requests race on a brand-new account. Also creates the profile
// item for an account that's never edited it (harmless - every reader
// already treats every field as optional).
export async function markFirstSeen(userId: string): Promise<boolean> {
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: key(userId),
        UpdateExpression: "SET firstSeenAt = :now",
        ConditionExpression: "attribute_not_exists(firstSeenAt)",
        ExpressionAttributeValues: { ":now": new Date().toISOString() },
      }),
    );
    return true;
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) return false;
    throw err;
  }
}

export async function setSignUpPlatform(userId: string, platform: ClientPlatform): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: "SET signUpPlatform = :platform",
      ExpressionAttributeValues: { ":platform": platform },
    }),
  );
}

// Part of the Admin "test as new user" reset (handler.ts's
// resetToNewUser) - the checklist comes back as for a brand-new account.
export async function clearOnboardingCompleted(userId: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: "REMOVE onboardingCompletedAt, introSeenAt",
    }),
  );
}

// Admin-only, separate from setProfile/ProfileEdits above so the
// self-service PUT /me/profile route has no way to flip this on itself.
// Plain UpdateCommand like setProfile - creates the profile item on its
// first use, same reasoning.
export async function setTestNewUser(userId: string, value: boolean): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: "SET testNewUser = :value",
      ExpressionAttributeValues: { ":value": value },
    }),
  );
}

// A Facilitator/Admin suspending the account (routes/chapters.ts's ban
// route) - separate from setProfile/ProfileEdits, like setTestNewUser, so
// the self-service PUT /me/profile can never touch it. Creates the
// profile item if the account has never saved one.
export async function suspend(
  userId: string,
  input: { by: string; chapterId: string },
): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression:
        "SET suspendedAt = :now, suspendedBy = :by, suspendedFromChapterId = :chapterId",
      ExpressionAttributeValues: {
        ":now": new Date().toISOString(),
        ":by": input.by,
        ":chapterId": input.chapterId,
      },
    }),
  );
}

export async function liftSuspension(userId: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(userId),
      UpdateExpression: "REMOVE suspendedAt, suspendedBy, suspendedFromChapterId",
    }),
  );
}
