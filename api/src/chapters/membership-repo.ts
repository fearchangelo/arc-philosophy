import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../lib/dynamo.js";
import { adjustMemberCount } from "./repo.js";
import { clearLeaderCache } from "../meetings/repo.js";
import type { BannedMember, Membership, Role } from "../types.js";

// PK=CHAPTER#<chapterId>, SK=MEMBER#<userId> - exported so
// meetings/reviews-repo.ts can build the membership half of its
// TransactWriteCommand (incrementing meetingsAttended) without a second,
// duplicated key-shape definition.
export function membershipKey(chapterId: string, userId: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: `MEMBER#${userId}` };
}
const key = membershipKey;

// GSI2PK=MEMBER#<userId>, GSI2SK=CHAPTER#<chapterId> - the reverse lookup
// (a user's own memberships across chapters) the base table's key shape
// can't answer on its own. See infra/lib/constructs/table.ts.
function gsi2Key(chapterId: string, userId: string) {
  return { GSI2PK: `MEMBER#${userId}`, GSI2SK: `CHAPTER#${chapterId}` };
}

// PK=CHAPTER#<chapterId>, SK=BANNED#<userId> - a sibling prefix to
// MEMBER# under the same chapter partition, not its own top-level entity.
function banKey(chapterId: string, userId: string) {
  return { PK: `CHAPTER#${chapterId}`, SK: `BANNED#${userId}` };
}

export async function getMembership(
  chapterId: string,
  userId: string,
): Promise<Membership | undefined> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: key(chapterId, userId) }),
  );
  return result.Item as Membership | undefined;
}

// A join is a no-op if the membership already exists, rather than an error
// - joining a chapter you're already in isn't exceptional.
export async function joinChapter(
  chapterId: string,
  userId: string,
  userName: string,
  profilePictureUrl: string | null = null,
): Promise<Membership> {
  const existing = await getMembership(chapterId, userId);
  if (existing) return existing;

  if (await isBanned(chapterId, userId)) {
    throw new Error("You've been removed from this chapter and can't rejoin");
  }

  const membership: Membership = {
    chapterId,
    userId,
    userName,
    role: "member",
    mutedByLeader: false,
    selfMuted: false,
    joinedAt: new Date().toISOString(),
    meetingsAttended: 0,
    ...(profilePictureUrl ? { profilePictureUrl } : {}),
  };
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { ...membership, ...key(chapterId, userId), ...gsi2Key(chapterId, userId) },
    }),
  );
  await adjustMemberCount(chapterId, 1);
  return membership;
}

export async function leaveChapter(chapterId: string, userId: string): Promise<void> {
  // ReturnValues tells us whether a membership actually existed to delete -
  // without it, leaving twice (a double-click, or a retry after a dropped
  // response) would decrement the chapter's memberCount a second time for
  // the same real departure.
  const result = await ddb.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: key(chapterId, userId),
      ReturnValues: "ALL_OLD",
    }),
  );
  if (result.Attributes) {
    await adjustMemberCount(chapterId, -1);
  }
  // A departing Facilitator stops counting as attending (meetings/repo.ts).
  clearLeaderCache(chapterId);
}

// The chapter's full roster, for the Members screen (ChapterMembers.tsx) -
// a plain array like listLeaderships(), since even the largest chapter's
// membership (up to ~5,000 - docs/PLAN.md's Non-Functional Requirements)
// is a bounded, cheap-enough single Query, not paginated.
export async function listMembers(chapterId: string): Promise<Membership[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `CHAPTER#${chapterId}`, ":prefix": "MEMBER#" },
    }),
  );
  return (result.Items ?? []) as Membership[];
}

// Just the chapter's Leaders ("Facilitators"), for the group page's
// Facilitators panel (handler.ts's GET .../facilitators). Paginated: the
// role filter applies after the read, so a big roster can span several
// 1MB pages even though only a handful of rows match.
export async function listLeaders(chapterId: string): Promise<Membership[]> {
  const found: Membership[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        FilterExpression: "#role = :leader",
        ExpressionAttributeNames: { "#role": "role" },
        ExpressionAttributeValues: {
          ":pk": `CHAPTER#${chapterId}`,
          ":prefix": "MEMBER#",
          ":leader": "leader",
        },
        ExclusiveStartKey: start,
      }),
    );
    found.push(...((page.Items ?? []) as Membership[]));
    start = page.LastEvaluatedKey;
  } while (start);
  return found;
}

// Bulk-creates member-role memberships for seed/demo purposes only (see
// scripts/seed/seed-fake-members.ts) - unlike joinChapter, this skips the
// existence check and doesn't touch memberCount (both wasteful at
// seed-script scale, where the caller already knows there's no collision
// and sets memberCount itself once, after every member is written).
// BatchWriteCommand caps at 25 items per call, hence the chunking.
export async function seedFakeMembers(
  chapterId: string,
  members: Array<{ userId: string; userName: string; joinedAt: string; meetingsAttended: number }>,
): Promise<void> {
  const items = members.map((m) => ({
    PutRequest: {
      Item: {
        ...key(chapterId, m.userId),
        ...gsi2Key(chapterId, m.userId),
        chapterId,
        userId: m.userId,
        userName: m.userName,
        role: "member" as const,
        mutedByLeader: false,
        selfMuted: false,
        joinedAt: m.joinedAt,
        meetingsAttended: m.meetingsAttended,
      },
    },
  }));

  for (let i = 0; i < items.length; i += 25) {
    await ddb.send(
      new BatchWriteCommand({ RequestItems: { [TABLE_NAME]: items.slice(i, i + 25) } }),
    );
  }
}

// Every chapter this user belongs to (any role), for the Profile page's
// "Your Chapters" section - the same GSI2 query listLeaderships runs,
// minus the role filter.
export async function listMemberships(userId: string): Promise<Membership[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: "GSI2",
      KeyConditionExpression: "GSI2PK = :pk",
      ExpressionAttributeValues: { ":pk": `MEMBER#${userId}` },
    }),
  );
  return (result.Items ?? []) as Membership[];
}

// Keeps every one of a user's memberships in sync with a Profile edit
// (handler.ts's PUT /me/profile) - userName/profilePictureUrl are
// denormalized onto each Membership row (see types.ts) so the member
// list (ChapterMembersPanel.tsx) can render names/photos from a single
// Query, not a per-member profile lookup. Fans out to every chapter a
// person belongs to, which in practice is a handful of UpdateCommands,
// not thousands.
export async function syncProfileToMemberships(
  userId: string,
  edits: { userName?: string; profilePictureUrl?: string },
): Promise<void> {
  const sets: string[] = [];
  const values: Record<string, unknown> = {};
  if (edits.userName !== undefined) {
    sets.push("userName = :userName");
    values[":userName"] = edits.userName;
  }
  if (edits.profilePictureUrl !== undefined) {
    sets.push("profilePictureUrl = :profilePictureUrl");
    values[":profilePictureUrl"] = edits.profilePictureUrl;
  }
  if (sets.length === 0) return;

  const memberships = await listMemberships(userId);
  await Promise.all(
    memberships.map((m) =>
      ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: key(m.chapterId, userId),
          UpdateExpression: `SET ${sets.join(", ")}`,
          ExpressionAttributeValues: values,
        }),
      ),
    ),
  );
}

// Chapters a user leads, for the web app's "Your Chapters" section
// (ChapterDirectory.tsx) - a plain array in the tiny-membership-count case
// (a person leads a handful of chapters at most), not paginated.
export async function listLeaderships(userId: string): Promise<Membership[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: "GSI2",
      KeyConditionExpression: "GSI2PK = :pk",
      // `role` is a plain attribute, not part of GSI2's key schema, so
      // filtering on it here is safe (unlike filtering on PK/SK - see
      // chat/repo.ts's listMessagesSince for why that distinction matters).
      FilterExpression: "#role = :leader",
      ExpressionAttributeNames: { "#role": "role" },
      ExpressionAttributeValues: { ":pk": `MEMBER#${userId}`, ":leader": "leader" },
    }),
  );
  return (result.Items ?? []) as Membership[];
}

// Appointing/removing a Leader requires the person to already be a Member
// (join first) - there's no standalone "Leader-only" record.
export async function setRole(chapterId: string, userId: string, role: Role): Promise<Membership> {
  const existing = await getMembership(chapterId, userId);
  if (!existing) {
    throw new Error(`Cannot set role: ${userId} is not a member of chapter ${chapterId}`);
  }

  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: key(chapterId, userId),
      UpdateExpression: "SET #role = :role",
      ExpressionAttributeNames: { "#role": "role" },
      ExpressionAttributeValues: { ":role": role },
    }),
  );
  // Facilitators count as attending every meeting (meetings/repo.ts) -
  // don't let this container serve the old list for the cache's TTL.
  clearLeaderCache(chapterId);
  return { ...existing, role };
}

// `ConditionExpression: attribute_exists(PK)` (both setters below) stops
// an UpdateCommand against a userId who was never a member from silently
// writing a new, partial item (no role/joinedAt) - the phantom record
// would otherwise permanently break that user's role/self-mute handling
// if they later actually joined (joinChapter treats any existing item as
// theirs). Mirrors setRole's existing membership check, enforced
// atomically by DynamoDB instead of a separate Get-then-Update.
export async function setMutedByLeader(
  chapterId: string,
  userId: string,
  mutedByLeader: boolean,
): Promise<void> {
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: key(chapterId, userId),
        UpdateExpression: "SET mutedByLeader = :m",
        ConditionExpression: "attribute_exists(PK)",
        ExpressionAttributeValues: { ":m": mutedByLeader },
      }),
    );
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) {
      throw new Error(`Cannot mute: ${userId} is not a member of chapter ${chapterId}`);
    }
    throw err;
  }
}

// A Member's own preference to hide other Members' messages - distinct
// from mutedByLeader, which stops the Member from *sending* messages.
export async function setSelfMuted(
  chapterId: string,
  userId: string,
  selfMuted: boolean,
): Promise<void> {
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: key(chapterId, userId),
        UpdateExpression: "SET selfMuted = :m",
        ConditionExpression: "attribute_exists(PK)",
        ExpressionAttributeValues: { ":m": selfMuted },
      }),
    );
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) {
      throw new Error(
        `Cannot update mute preference: ${userId} is not a member of chapter ${chapterId}`,
      );
    }
    throw err;
  }
}

// A Leader/Admin's stronger alternative to mute: removes the membership
// (like leaveChapter, including the memberCount adjustment) and
// additionally leaves a BANNED# record behind so joinChapter refuses a
// rejoin. Banning someone who isn't currently a member (already left, or
// never joined) still writes the ban record - the point is blocking
// future joins, not just ending a current one. The account-wide
// suspension that goes with it is the route's job (routes/chapters.ts).
export async function banMember(
  chapterId: string,
  userId: string,
  userName: string,
  bannedBy: string,
  reason: string | null,
): Promise<void> {
  const existing = await ddb.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: key(chapterId, userId),
      ReturnValues: "ALL_OLD",
    }),
  );
  if (existing.Attributes) {
    await adjustMemberCount(chapterId, -1);
  }
  // In case they were a Facilitator (meetings/repo.ts counts those as
  // attending every meeting).
  clearLeaderCache(chapterId);

  const ban: BannedMember = {
    chapterId,
    userId,
    userName,
    reason,
    bannedBy,
    bannedAt: new Date().toISOString(),
  };
  await ddb.send(
    new PutCommand({ TableName: TABLE_NAME, Item: { ...ban, ...banKey(chapterId, userId) } }),
  );
}

export async function unbanMember(chapterId: string, userId: string): Promise<void> {
  await ddb.send(new DeleteCommand({ TableName: TABLE_NAME, Key: banKey(chapterId, userId) }));
}

export async function isBanned(chapterId: string, userId: string): Promise<boolean> {
  const result = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: banKey(chapterId, userId) }),
  );
  return Boolean(result.Item);
}

// The chapter's banned-members list, for a Leader/Admin oversight screen -
// same "small enough to fetch in full" reasoning as listMembers.
export async function listBanned(chapterId: string): Promise<BannedMember[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `CHAPTER#${chapterId}`, ":prefix": "BANNED#" },
    }),
  );
  return (result.Items ?? []) as BannedMember[];
}
