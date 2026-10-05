import { useState } from "react";
import { createPortal } from "react-dom";
import type { EffectiveTopic } from "../lib/types";
import { t } from "../i18n";

function shareText(topic: EffectiveTopic): string {
  return [topic.text, topic.description, topic.jumpOffQuestions].filter(Boolean).join("\n\n");
}

// Opened by clicking the topic title in TopicBanner.tsx - the banner only
// ever shows the topic's name, not its description/jump-off questions
// (both snapshotted onto EffectiveTopic at publish time - see
// api/src/types.ts's WeeklyTopic comment for why that's a snapshot rather
// than a live catalog lookup). A long topic (image + description + a
// dozen jump-off questions) can easily outgrow a phone screen - header
// and footer are outside the scrolling body (not just sticky within it)
// so Close and Print/Share stay reachable no matter how far down the
// questions run.
export function TopicDetailModal({
  topic,
  onClose,
}: {
  topic: EffectiveTopic;
  onClose: () => void;
}) {
  const [shared, setShared] = useState(false);

  async function handleShare() {
    const text = shareText(topic);
    if (navigator.share) {
      try {
        await navigator.share({ title: topic.text, text });
      } catch {
        // AbortError from the user dismissing the share sheet - not a real
        // failure, nothing to show for it.
      }
      return;
    }
    // No Web Share API (most desktop browsers) - copy instead, so the
    // button still does something useful rather than silently failing.
    try {
      await navigator.clipboard.writeText(text);
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    } catch {
      // Clipboard access denied - nothing more to fall back to.
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card topic-detail-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="topic-detail-header">
          <h3>{topic.text}</h3>
          <button className="mute-btn" onClick={onClose} aria-label={t("common.close")}>
            {t("common.close")}
          </button>
        </div>

        <div className="topic-detail-body">
          {topic.imageUrl && (
            <img
              src={topic.imageUrl}
              alt=""
              style={{
                maxWidth: "100%",
                borderRadius: "var(--radius-sm)",
                display: "block",
                marginBottom: 14,
              }}
            />
          )}
          {topic.description && <p style={{ whiteSpace: "pre-line" }}>{topic.description}</p>}
          {topic.jumpOffQuestions && (
            <>
              <h4 style={{ marginBottom: 6 }}>{t("topic.jumpOffQuestions")}</h4>
              <p style={{ whiteSpace: "pre-line", margin: 0 }}>{topic.jumpOffQuestions}</p>
            </>
          )}
          {!topic.description && !topic.jumpOffQuestions && (
            <p className="muted">{t("topic.noDetails")}</p>
          )}
        </div>

        <div className="topic-detail-footer">
          <button className="btn outline" onClick={() => window.print()}>
            {t("topic.print")}
          </button>
          <button className="btn outline" onClick={handleShare}>
            {shared ? t("common.copied") : t("common.share")}
          </button>
        </div>
      </div>

      {/* A sibling of #root (see index.css's #topic-print-portal), not a
          descendant of this modal - printing by hiding everything *except*
          one nested element (the old .topic-print-area approach) still
          reserves that hidden content's full layout height, which is what
          produced extra blank pages on a tall page like ChapterChat.tsx.
          Hiding #root entirely and showing only this sibling avoids that:
          the printed page's height is exactly this content's height, no
          more. Screen-only, never rendered visibly (index.css keeps it
          display:none outside @media print) - title + jump-off questions
          only, no image (ink, and rarely useful once printed) and no
          description (redundant with the title for a printed reference). */}
      {createPortal(
        <div id="topic-print-portal">
          <h1>{topic.text}</h1>
          {topic.jumpOffQuestions && (
            <p style={{ whiteSpace: "pre-line" }}>{topic.jumpOffQuestions}</p>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
