import { generateCollation } from "../collation/repo.js";

// EventBridge Scheduler target (infra/lib/constructs/collation-job.ts) -
// the one true cron in this system (docs/PLAN.md's Stack section). Takes
// no meaningful input; runs weekly to snapshot that week's meeting photos.
export async function handler(): Promise<void> {
  const collation = await generateCollation();
  console.log(`Generated collation for ${collation.weekId}: ${collation.photos.length} photo(s)`);
}
