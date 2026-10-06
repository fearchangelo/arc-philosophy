// One-off seed script:
//   TABLE_NAME=... npx tsx scripts/seed/seed-topic-catalog.ts
import { readFile } from "node:fs/promises";
import { createTopic } from "../../api/src/topic-catalog/repo.js";

// topics-data.json still carries a "description" per topic - topics no
// longer have one, so only the name is used.
interface SeedTopic {
  name: string;
}

async function main() {
  const raw = await readFile(new URL("./topics-data.json", import.meta.url), "utf-8");
  const topics = JSON.parse(raw) as SeedTopic[];

  for (const topic of topics) {
    const entry = await createTopic(topic.name);
    console.log(`Created "${entry.name}" (${entry.slug})`);
  }

  console.log(`\nDone. ${topics.length} topics seeded.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
