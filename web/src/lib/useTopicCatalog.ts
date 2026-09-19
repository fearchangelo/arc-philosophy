import { useEffect, useState } from "react";
import { api } from "./api";

// Shared by AdminWeeklyTopic.tsx and TopicBanner.tsx's override form - both
// want the same <datalist> of catalog names for autocomplete, and neither
// treats a failed fetch as fatal (it's a nice-to-have suggestion list, not
// required to set a topic).
export function useTopicCatalogNames(): string[] {
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    api
      .listTopicCatalog()
      .then((topics) => setNames(topics.map((t) => t.name)))
      .catch(() => {
        /* autocomplete is a nice-to-have; silently do without it */
      });
  }, []);

  return names;
}
