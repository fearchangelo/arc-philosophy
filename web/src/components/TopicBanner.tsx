import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { TopicDetailModal } from "./TopicDetailModal";
import type { EffectiveTopic } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// The group page's "This week's topic" card - SPEC.md's Weekly Topic: the
// global directive, or the group's own for this week if one was set. Just
// the title and image; the title opens the topic's jump-off questions
// (TopicDetailModal.tsx). Publishing the global topic is Admin-only
// (AdminWeeklyTopic.tsx); a single meeting's topic is set in EditMeeting.
export function TopicBanner({ chapterId }: { chapterId: string }) {
  const [topic, setTopic] = useState<EffectiveTopic | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [showDetail, setShowDetail] = useState(false);

  usePageLoading(!loaded);
  useEffect(() => {
    api
      .getChapterTopic(chapterId)
      .then(setTopic)
      .catch(() => setTopic(null))
      .finally(() => setLoaded(true));
  }, [chapterId]);

  if (!loaded) return null;

  return (
    <div className="admin-panel topic-banner">
      <h3>{t("topic.thisWeeksTopic")}</h3>
      {topic ? (
        <>
          {topic.imageUrl && <img className="topic-banner-image" src={topic.imageUrl} alt="" />}
          <button className="topic-title-btn" onClick={() => setShowDetail(true)}>
            {topic.text}
          </button>
        </>
      ) : (
        <p className="muted">{t("topic.noneThisWeek")}</p>
      )}

      {topic && showDetail && (
        <TopicDetailModal topic={topic} onClose={() => setShowDetail(false)} />
      )}
    </div>
  );
}
