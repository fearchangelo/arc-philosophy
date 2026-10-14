import { useEffect, useState } from "react";
import { api } from "./api";
import { usePageLoading } from "./pageReady";
import type { TopicCatalogEntry } from "./types";

// Shared by AdminWeeklyTopic.tsx and TopicBanner.tsx's override form - both
// want the same catalog for picking an existing topic, and neither treats
// a failed fetch as fatal (it's a nice-to-have picker, not required to set
// a topic by typing one directly). `enabled` defaults to true for
// AdminWeeklyTopic.tsx (already Admin-gated by its own route); TopicBanner.tsx
// passes its own canModerate, since every visitor - a plain Member, a
// signed-in non-member previewer, even someone fully signed out - renders
// TopicBanner, but only a Leader/Admin has any use for this picker.
// Without this, every one of them fired an authenticated-only /topic-catalog
// request that always 401'd for anyone without moderation rights.
export function useTopicCatalog(enabled = true): TopicCatalogEntry[] {
  const [topics, setTopics] = useState<TopicCatalogEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  usePageLoading(enabled && !loaded);

  useEffect(() => {
    if (!enabled) return;
    api
      .listTopicCatalog()
      .then(setTopics)
      .catch(() => {
        /* the picker is a nice-to-have; silently do without it */
      })
      .finally(() => setLoaded(true));
  }, [enabled]);

  return topics;
}
