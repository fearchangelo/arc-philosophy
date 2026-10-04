import { createHash } from "node:crypto";
import { DeleteCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";

export type DevicePlatform = "ios" | "android";

export interface Device {
  userId: string;
  platform: DevicePlatform;
  /** APNs device token (iOS) or FCM registration token (Android). */
  token: string;
  updatedAt: string;
}

// PK=USER#<userId>, SK=DEVICE#<hash of token> - every phone a user has
// signed in to the mobile app on (mobile/, via POST /me/devices), for push
// notifications (push/send.ts). Keyed by a hash so a long FCM token makes
// a short, fixed-length sort key; re-registering the same token just
// overwrites its own row.
function tokenKey(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 32);
}

function key(userId: string, token: string) {
  return { PK: `USER#${userId}`, SK: `DEVICE#${tokenKey(token)}` };
}

export async function registerDevice(
  userId: string,
  platform: DevicePlatform,
  token: string,
): Promise<void> {
  const device: Device = { userId, platform, token, updatedAt: new Date().toISOString() };
  await ddb.send(
    new PutCommand({ TableName: TABLE_NAME, Item: { ...device, ...key(userId, token) } }),
  );
}

// Signing out of the app (so a shared phone stops getting the previous
// user's notifications), or a token the push service reports as no longer
// valid (push/send.ts).
export async function removeDevice(userId: string, token: string): Promise<void> {
  await ddb.send(new DeleteCommand({ TableName: TABLE_NAME, Key: key(userId, token) }));
}

export async function listDevices(userId: string): Promise<Device[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `USER#${userId}`, ":prefix": "DEVICE#" },
    }),
  );
  return (result.Items ?? []) as Device[];
}
