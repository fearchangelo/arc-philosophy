import { useEffect, useState } from "react";
import { api } from "./api";
import { usePageLoading } from "./pageReady";
import { FEATURE_FLAG_KEYS, type FeatureFlags } from "./types";

// Every backlog feature (docs/BACKLOG.md) is off by default - matches
// api/src/flags/repo.ts's ALL_OFF, so a page that renders before the real
// fetch resolves (or if it fails) never shows a disabled feature's UI.
const ALL_OFF: FeatureFlags = Object.fromEntries(
  FEATURE_FLAG_KEYS.map((k) => [k, false]),
) as FeatureFlags;

// Shared by every page that needs to know whether a backlog feature is on
// - same "fetch once, fail quietly" shape as useTopicCatalog.ts. Flags
// change rarely (an Admin flipping a switch on AdminFeatureFlags.tsx), so
// there's no live-update/websocket concern here - a page just needs to
// reload to pick up a change, same as any other admin-configured setting.
export function useFeatureFlags(): FeatureFlags {
  const [flags, setFlags] = useState<FeatureFlags>(ALL_OFF);
  const [loaded, setLoaded] = useState(false);
  usePageLoading(!loaded);

  useEffect(() => {
    api
      .getFeatureFlags()
      .then(setFlags)
      .catch(() => {
        /* stays all-off, the safe default, if this fails */
      })
      .finally(() => setLoaded(true));
  }, []);

  return flags;
}
