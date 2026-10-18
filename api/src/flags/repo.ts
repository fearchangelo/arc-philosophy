import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey, type FeatureFlags } from "../types.js";

// PK=CONFIG, SK=FEATURE_FLAGS - one global item, not per-chapter: every
// backlog feature behind a flag (docs/BACKLOG.md) is a network-wide
// on/off switch an Admin throws, not a per-chapter setting.
const KEY = { PK: "CONFIG", SK: "FEATURE_FLAGS" };

const ALL_OFF: FeatureFlags = Object.fromEntries(
  FEATURE_FLAG_KEYS.map((k) => [k, false]),
) as FeatureFlags;

// A key absent from the stored item (never toggled on, or added after this
// item was last written) defaults to false - "off" is always the safe
// default, never "on by omission".
export async function getFlags(): Promise<FeatureFlags> {
  const result = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: KEY }));
  const stored = (result.Item ?? {}) as Partial<FeatureFlags>;
  return { ...ALL_OFF, ...stored };
}

export async function setFlag(key: FeatureFlagKey, value: boolean): Promise<FeatureFlags> {
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: KEY,
      UpdateExpression: "SET #k = :v",
      ExpressionAttributeNames: { "#k": key },
      ExpressionAttributeValues: { ":v": value },
    }),
  );
  return getFlags();
}
