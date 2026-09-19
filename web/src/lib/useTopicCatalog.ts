import { useEffect, useState } from "react";
import { api } from "./api";
import type { TopicCatalogEntry } from "./types";

// Shared by AdminWeeklyTopic.tsx and TopicBanner.tsx's override form - both
// want the same catalog for picking an existing topic, and neither treats
// a failed fetch as fatal (it's a nice-to-have picker, not required to set
// a topic by typing one directly).
export function useTopicCatalog(): TopicCatalogEntry[] {
  const [topics, setTopics] = useState<TopicCatalogEntry[]>([]);

  useEffect(() => {
    api
      .listTopicCatalog()
      .then(setTopics)
      .catch(() => {
        /* the picker is a nice-to-have; silently do without it */
      });
  }, []);

  return topics;
}
