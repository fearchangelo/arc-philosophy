// Resets the live data to a "clean slate" (first run 2026-10-02): every
// Group kept as-is, everything that's activity rather than configuration
// wiped. Dry run by default - prints what it would delete; pass --apply to
// actually delete.
//
//   TABLE_NAME=... USER_POOL_ID=... KEEP_EMAILS=a@example.com,b@example.com \
//     npx tsx scripts/maintenance/reset-to-clean-slate.ts [--apply]
//
// KEEP_EMAILS is required, and is every account to keep besides the e2e
// test admin - normally all the real Admins.
//
// Deletes:
//   - every meeting, RSVP, and review       (CHAPTER#*, SK MEETING#...)
//   - every recurring schedule              (CHAPTER#*, SK RECURRENCE)
//   - every chat message                    (CHAPTER#*, SK MESSAGE#...)
//   - every group membership except those of KEEP_EMAILS' accounts -
//     including seed-fake-members.ts's "fake-" rows
//   - every notification                    (USER#*, SK NOTIFICATION#...)
//   - every other USER#<sub> item (profile, ...) for non-kept accounts
//   - the whole audit log                   (ADMIN#AUDIT)
//   - every Cognito user except KEEP_EMAILS
// then recomputes each Group's memberCount (metadata + directory copies).
//
// Keeps: Groups (CHAPTER#/METADATA + CHAPTERS directory), topic catalog,
// weekly topics/overrides, collations, topic suggestions, feature flags.
import { BatchWriteCommand, ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import {
  AdminDeleteUserCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  type UserType,
} from "@aws-sdk/client-cognito-identity-provider";
import { ddb, TABLE_NAME } from "../../api/src/lib/dynamo.js";
import { countMembers, listChapters } from "../../api/src/chapters/repo.js";

const KEEP_FROM_ENV = (process.env.KEEP_EMAILS ?? "")
  .split(",")
  .map((email) => email.trim())
  .filter(Boolean);
const KEEP_EMAILS = new Set(["e2e-admin@example.com", ...KEEP_FROM_ENV]);

const USER_POOL_ID = process.env.USER_POOL_ID ?? "";
const APPLY = process.argv.includes("--apply");
const cognito = new CognitoIdentityProviderClient({});

function attr(u: UserType, name: string): string | undefined {
  return u.Attributes?.find((a) => a.Name === name)?.Value;
}

async function listAllCognitoUsers(): Promise<UserType[]> {
  const users: UserType[] = [];
  let token: string | undefined;
  do {
    const page = await cognito.send(
      new ListUsersCommand({ UserPoolId: USER_POOL_ID, PaginationToken: token }),
    );
    users.push(...(page.Users ?? []));
    token = page.PaginationToken;
  } while (token);
  return users;
}

type Key = { PK: string; SK: string };

async function scanAllKeys(): Promise<Key[]> {
  const keys: Key[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        ProjectionExpression: "PK, SK",
        ExclusiveStartKey: start,
      }),
    );
    keys.push(...((page.Items ?? []) as Key[]));
    start = page.LastEvaluatedKey;
  } while (start);
  return keys;
}

function category(key: Key, keepSubs: Set<string>): string | null {
  const { PK, SK } = key;
  if (PK === "ADMIN#AUDIT") return "audit log";
  if (PK.startsWith("CHAPTER#")) {
    if (SK.startsWith("MEETING#")) {
      if (SK.includes("#RSVP#")) return "RSVPs";
      if (SK.includes("#REVIEW#")) return "reviews";
      return "meetings";
    }
    if (SK === "RECURRENCE") return "recurring schedules";
    if (SK.startsWith("MESSAGE#")) return "chat messages";
    if (SK.startsWith("MEMBER#")) {
      const userId = SK.slice("MEMBER#".length);
      if (keepSubs.has(userId)) return null;
      return userId.startsWith("fake-") ? "fake memberships" : "memberships (deleted users)";
    }
    return null;
  }
  if (PK.startsWith("USER#")) {
    if (SK.startsWith("NOTIFICATION#")) return "notifications";
    const userId = PK.slice("USER#".length);
    return keepSubs.has(userId) ? null : `user items (${SK.split("#")[0]}, deleted users)`;
  }
  return null;
}

async function batchDelete(keys: Key[]): Promise<void> {
  for (let i = 0; i < keys.length; i += 25) {
    let pending = keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } }));
    // BatchWrite can hand back UnprocessedItems under throttling - retry
    // those until they're all through.
    for (let attempt = 0; pending.length > 0; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, Math.min(2000, 100 * 2 ** attempt)));
      const res = await ddb.send(
        new BatchWriteCommand({ RequestItems: { [TABLE_NAME]: pending } }),
      );
      pending = (res.UnprocessedItems?.[TABLE_NAME] ?? []) as typeof pending;
    }
    if ((i / 25) % 40 === 0)
      console.log(`  deleted ${Math.min(i + 25, keys.length)}/${keys.length}`);
  }
}

async function main() {
  if (!TABLE_NAME || !USER_POOL_ID) throw new Error("TABLE_NAME and USER_POOL_ID are required");
  // Everyone not on the keep list is deleted, so an unset list must stop
  // the run rather than wipe every real account.
  if (KEEP_FROM_ENV.length === 0) throw new Error("KEEP_EMAILS is required");
  console.log(`${APPLY ? "APPLYING" : "DRY RUN"} against ${TABLE_NAME} / ${USER_POOL_ID}\n`);

  const users = await listAllCognitoUsers();
  const kept = users.filter((u) => KEEP_EMAILS.has(attr(u, "email") ?? ""));
  const removed = users.filter((u) => !KEEP_EMAILS.has(attr(u, "email") ?? ""));
  const keepSubs = new Set(kept.map((u) => attr(u, "sub")!));
  const missing = [...KEEP_EMAILS].filter((e) => !kept.some((u) => attr(u, "email") === e));
  if (missing.length > 0) throw new Error(`Keep-list accounts not found: ${missing.join(", ")}`);

  console.log(`Cognito: keeping ${kept.length}, deleting ${removed.length}:`);
  for (const u of removed) {
    console.log(`  - ${attr(u, "email")} ${attr(u, "phone_number") ?? ""} (${attr(u, "sub")})`);
  }

  const keys = await scanAllKeys();
  const toDelete: Key[] = [];
  const counts = new Map<string, number>();
  for (const key of keys) {
    const cat = category(key, keepSubs);
    if (!cat) continue;
    toDelete.push(key);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  console.log(`\nDynamoDB: ${keys.length} items scanned, ${toDelete.length} to delete:`);
  for (const [cat, n] of [...counts].sort()) console.log(`  ${String(n).padStart(6)}  ${cat}`);

  if (!APPLY) {
    console.log("\nDry run only - rerun with --apply to delete.");
    return;
  }

  console.log("\nDeleting DynamoDB items...");
  await batchDelete(toDelete);

  console.log("Deleting Cognito users...");
  for (const u of removed) {
    await cognito.send(
      new AdminDeleteUserCommand({ UserPoolId: USER_POOL_ID, Username: u.Username! }),
    );
  }

  console.log("Recomputing member counts...");
  for (const chapter of await listChapters()) {
    const memberCount = await countMembers(chapter.id);
    for (const Key of [
      { PK: `CHAPTER#${chapter.id}`, SK: "METADATA" },
      { PK: "CHAPTERS", SK: `CHAPTER#${chapter.id}` },
    ]) {
      await ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key,
          UpdateExpression: "SET memberCount = :n",
          ExpressionAttributeValues: { ":n": memberCount },
        }),
      );
    }
    if (memberCount > 0) console.log(`  ${chapter.name}: ${memberCount}`);
  }

  console.log("\nDone.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
