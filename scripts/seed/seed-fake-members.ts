// One-off seed script: populates each chapter's roster with fake members,
// sized proportionally to that location's real Meetup.com group (from
// https://www.practicalphilosophy.club/practical-philosophy-locations/ and
// each listed group's own member count), capped at 100 per chapter. A
// location that shares one real Meetup group with several of our chapters
// (e.g. all of Ontario) has that group's count split evenly across them.
// A location with no discoverable real group gets a small, deliberately
// modest placeholder count instead of pretending to have real data.
//
// Fake members are cosmetic only: userId is a synthetic "fake-<uuid>" (grep
// "fake-" to find/remove them later), role is always "member" (fake
// Leaders would be confusing - Leader is a real, appointed responsibility),
// and they can never sign in.
//
//   TABLE_NAME=... npx tsx scripts/seed/seed-fake-members.ts
import { randomUUID } from "node:crypto";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME } from "../../api/src/lib/dynamo.js";
import { countMembers, listChapters } from "../../api/src/chapters/repo.js";
import { seedFakeMembers } from "../../api/src/chapters/membership-repo.js";

const MAX_PER_CHAPTER = 100;

// Real Meetup member counts, already divided across shared-group locations
// and capped at MAX_PER_CHAPTER. Chapters not listed here have no
// discoverable real Meetup group and get FALLBACK_TARGETS below instead.
const TARGETS: Record<string, number> = {
  // Canada - practical-philosophy (Vancouver, 2528), practical-philosophy-
  // club-ontario (9265, shared by 14 Ontario-area chapters), Montreal
  // (1707), Winnipeg (280) - all well above 100 even after splitting.
  Vancouver: 100,
  Toronto: 100,
  Mississauga: 100,
  Hamilton: 100,
  Montreal: 100,
  Pickering: 100,
  Vaughan: 100,
  Scarborough: 100,
  "Niagara Falls": 100,
  Winnipeg: 100,
  Burlington: 100,
  "Thunder Bay": 100,
  "Kitchener-Waterloo": 100,
  "Richmond Hill": 100,
  "London, Ontario": 100,
  Newmarket: 100,
  "North York": 100,

  // United States
  Dallas: 100,
  "New York": 100,
  Boston: 100, // shared with Norwood (258 / 2 still > 100)
  Norwood: 100,
  "Los Angeles": 100,
  "Kansas City": 100,
  Houston: 100,
  Seattle: 100,
  Milwaukee: 100,
  Durham: 62, // real count (62) is under the cap - use it as-is

  // Latin America - practical-philosophy-mexico (656) shared by 3 chapters
  "Playa Del Carmen": 100,
  CDMX: 100,
  "PDC - Español": 100,
  "Buenos Aires": 100,

  // Europe
  Valencia: 100,
  Barcelona: 100, // shared with Girona (463 / 2 still > 100)
  Girona: 100,
  Lyon: 100,
  Cologne: 100,
  Rome: 82, // real count (82) is under the cap - use it as-is
  Stockholm: 100,
  Warsaw: 100,
  Paris: 100,
  Malaga: 100,
  "London, England": 100,
  Copenhagen: 100,

  // Asia
  Tokyo: 100,
  Manila: 100, // shared with Baliwag (1588 / 2 still > 100)
  Baliwag: 100,
  Bali: 100,
  "Da Nang": 100,
  Saigon: 100,
  Singapore: 100,
  Taipei: 100,
  Bangkok: 100,

  // Australia
  Perth: 100,
  Sydney: 100,

  // Middle East
  Doha: 100,
  Dubai: 100,
  Jeddah: 100,
};

// Every other chapter: no real Meetup group was found for it (either it
// isn't listed on the locations page, or its linked group page didn't
// resolve - see Kraków). A modest, hand-varied placeholder rather than 0
// or a copy-pasted round number.
const FALLBACK_TARGETS: Record<string, number> = {
  Chattanooga: 18,
  Butler: 12,
  "San Francisco": 25,
  "Washington, DC": 22,
  "St. Louis": 16,
  Saltillo: 14,
  Querétaro: 19,
  "San Miguel De Allende": 27,
  Reykjavík: 15,
  Kraków: 20,
  Sibiu: 11,
  Malta: 17,
  Cagliari: 13,
  Yerevan: 21,
  Ericeira: 16,
  Vilnius: 14,
  "St. Gallen": 18,
  Athlone: 9,
  Mumbai: 24,
  "Quy Nhơn": 13,
  Colombo: 17,
  Bengaluru: 22,
  Shanghai: 19,
  Sapporo: 15,
  Illawarra: 12,
  Cairns: 14,
  Cairo: 20,
};

const FIRST_NAMES = [
  "James", "Maria", "Wei", "Yuki", "Ahmed", "Sofia", "Liam", "Emma", "Carlos", "Anna",
  "Hiroshi", "Fatima", "Lucas", "Isabella", "Chen", "Priya", "Omar", "Elena", "Noah", "Mia",
  "Diego", "Aisha", "Kenji", "Olivia", "Mohammed", "Camila", "Yuto", "Zara", "Mateus", "Ingrid",
  "Raj", "Chloe", "Andres", "Nadia", "Haruto", "Valentina", "Karim", "Freya", "Tomás", "Leila",
];

const LAST_NAMES = [
  "Silva", "Kim", "Garcia", "Nakamura", "Khan", "Rossi", "Johnson", "Müller", "Nguyen", "Santos",
  "Andersson", "Cohen", "Dubois", "Ivanov", "Tanaka", "Hassan", "Costa", "Novak", "Yamamoto", "Ali",
  "Fernandez", "Larsen", "Sato", "Kowalski", "Martins", "Popescu", "Suzuki", "Ahmadi", "Rodrigues", "Lindqvist",
  "Patel", "Moreau", "Petrov", "Osei", "Wong", "Haddad", "Kovac", "Lund", "Torres", "Batista",
];

function randomName(used: Set<string>): string {
  for (let i = 0; i < 50; i++) {
    const name = `${FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)]} ${LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)]}`;
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  // Pool (1,600 combinations) exhausted - only possible above ~1,550 picks
  // in one chapter, far past MAX_PER_CHAPTER. A repeat is harmless either way.
  return `${FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)]} ${LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)]}`;
}

function randomJoinedAt(): string {
  const daysAgo = Math.floor(Math.random() * 730) + 1; // up to 2 years back
  return new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();
}

async function setChapterMemberCount(chapterId: string, count: number): Promise<void> {
  await Promise.all([
    ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: `CHAPTER#${chapterId}`, SK: "METADATA" },
        UpdateExpression: "SET memberCount = :n",
        ExpressionAttributeValues: { ":n": count },
      }),
    ),
    ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: "CHAPTERS", SK: `CHAPTER#${chapterId}` },
        UpdateExpression: "SET memberCount = :n",
        ExpressionAttributeValues: { ":n": count },
      }),
    ),
  ]);
}

async function main() {
  const chapters = await listChapters();
  let totalCreated = 0;
  let totalSkipped = 0;

  for (const chapter of chapters) {
    const target = Math.min(MAX_PER_CHAPTER, TARGETS[chapter.name] ?? FALLBACK_TARGETS[chapter.name] ?? 0);
    if (target === 0) {
      console.warn(`${chapter.name}: no target defined at all - skipping`);
      continue;
    }

    const existing = await countMembers(chapter.id);
    const toCreate = Math.max(0, target - existing);
    if (toCreate === 0) {
      console.log(`${chapter.name}: already at/above target (${existing}/${target}) - skipping`);
      totalSkipped++;
      continue;
    }

    const used = new Set<string>();
    const members = Array.from({ length: toCreate }, () => ({
      userId: `fake-${randomUUID()}`,
      userName: randomName(used),
      joinedAt: randomJoinedAt(),
      meetingsAttended: Math.floor(Math.random() * 12),
    }));

    await seedFakeMembers(chapter.id, members);
    const newCount = existing + toCreate;
    await setChapterMemberCount(chapter.id, newCount);

    console.log(`${chapter.name}: seeded ${toCreate} fake member(s) (${newCount}/${target})`);
    totalCreated += toCreate;
  }

  console.log(`\nDone. ${totalCreated} fake membership(s) created across ${chapters.length - totalSkipped} chapter(s), ${totalSkipped} already at target.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
