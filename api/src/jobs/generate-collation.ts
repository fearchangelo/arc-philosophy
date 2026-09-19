import { generateCollation } from "../collation/repo.js";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

// EventBridge Scheduler target (infra/lib/constructs/collation-job.ts) -
// the one true cron in this system (docs/PLAN.md's Stack section), firing
// Monday 06:00 UTC. `generateCollation`'s default (no `now` passed) targets
// the Mon-Sun week *containing* `now` - which, run on a Monday, is the
// week that just started, not the one that just ended. Backdating by a day
// lands on Sunday, still inside the completed week, so the cron actually
// snapshots what it's meant to. The on-demand "generate now" admin action
// (POST /admin/collations/generate) deliberately does NOT do this
// backdating - it targets the current week, matching its own UI label.
export async function handler(): Promise<void> {
  const collation = await generateCollation(new Date(Date.now() - ONE_DAY_MS));
  console.log(`Generated collation for ${collation.weekId}: ${collation.photos.length} photo(s)`);
}
