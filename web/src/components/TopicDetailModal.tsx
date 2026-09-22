import { useState } from "react";
import type { EffectiveTopic } from "../lib/types";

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
          <button className="mute-btn" onClick={onClose} aria-label="Close">
            Close
          </button>
        </div>

        <div className="topic-detail-body topic-print-area">
          {/* Screen-hidden, print-only duplicate of the sticky header's
              title - that header lives outside .topic-print-area (it also
              holds the Close button, which must never print), so without
              this a printed/PDF'd copy would be missing its own title. */}
          <h3 className="topic-print-title">{topic.text}</h3>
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
              <h4 style={{ marginBottom: 6 }}>Jump-Off Questions</h4>
              <p style={{ whiteSpace: "pre-line", margin: 0 }}>{topic.jumpOffQuestions}</p>
            </>
          )}
          {!topic.description && !topic.jumpOffQuestions && (
            <p className="muted">No description or jump-off questions were set for this topic.</p>
          )}
        </div>

        <div className="topic-detail-footer">
          <button className="btn outline" onClick={() => window.print()}>
            Print
          </button>
          <button className="btn outline" onClick={handleShare}>
            {shared ? "Copied!" : "Share"}
          </button>
        </div>
      </div>
    </div>
  );
}
