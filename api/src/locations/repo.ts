import { randomUUID } from "node:crypto";
import { DeleteCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import type { MeetingLocation } from "../types.js";

// A group's saved venues - see types.ts's MeetingLocation.
function locationKey(chapterId: string, id: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: `LOCATION#${id}` };
}

function clean(fields: { name: unknown; address: unknown }): { name: string; address: string } {
  const name = typeof fields.name === "string" ? fields.name.trim() : "";
  const address = typeof fields.address === "string" ? fields.address.trim() : "";
  if (!name) throw new Error("A location needs a name");
  if (!address) throw new Error("A location needs an address");
  if (name.length > 120 || address.length > 300) throw new Error("That location is too long");
  return { name, address };
}

/** The saved venue's name for a meeting's address, or null. A meeting
 *  keeps only its own copy of the address (see types.ts's
 *  MeetingLocation), so the name is matched back by address at read time,
 *  the same way LocationPicker.tsx shows which saved venue is picked. */
export function venueNameFor(venues: MeetingLocation[], address: string): string | null {
  const wanted = address.trim().toLowerCase();
  return venues.find((v) => v.address.trim().toLowerCase() === wanted)?.name ?? null;
}

/** Alphabetical by name. */
export async function listLocations(chapterId: string): Promise<MeetingLocation[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `CHAPTER#${chapterId}`, ":prefix": "LOCATION#" },
    }),
  );
  return ((result.Items ?? []) as Array<MeetingLocation & { PK?: string; SK?: string }>)
    .map(({ PK: _pk, SK: _sk, ...l }) => l)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createLocation(
  chapterId: string,
  fields: { name: unknown; address: unknown },
): Promise<MeetingLocation> {
  const now = new Date().toISOString();
  const location: MeetingLocation = {
    id: randomUUID(),
    chapterId,
    ...clean(fields),
    createdAt: now,
    updatedAt: now,
  };
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...location, ...locationKey(chapterId, location.id) },
    }),
  );
  return location;
}

export async function updateLocation(
  chapterId: string,
  id: string,
  fields: { name: unknown; address: unknown },
): Promise<MeetingLocation> {
  const { name, address } = clean(fields);
  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: locationKey(chapterId, id),
      UpdateExpression: "SET #name = :name, address = :address, updatedAt = :now",
      ExpressionAttributeNames: { "#name": "name" },
      ExpressionAttributeValues: {
        ":name": name,
        ":address": address,
        ":now": new Date().toISOString(),
      },
      ConditionExpression: "attribute_exists(PK)",
      ReturnValues: "ALL_NEW",
    }),
  );
  const {
    PK: _pk,
    SK: _sk,
    ...location
  } = result.Attributes as MeetingLocation & {
    PK: string;
    SK: string;
  };
  return location;
}

export async function deleteLocation(chapterId: string, id: string): Promise<void> {
  await ddb.send(new DeleteCommand({ TableName: TABLE_NAME, Key: locationKey(chapterId, id) }));
}
