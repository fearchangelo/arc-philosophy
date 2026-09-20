import type { EffectiveTopic } from "../lib/types";

// Opened by clicking the topic title in TopicBanner.tsx - the banner only
// ever shows the topic's name, not its description/jump-off questions
// (both snapshotted onto EffectiveTopic at publish time - see
// api/src/types.ts's WeeklyTopic comment for why that's a snapshot rather
// than a live catalog lookup).
export function TopicDetailModal({ topic, onClose }: { topic: EffectiveTopic; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="topic-print-area">
          <h3 style={{ marginTop: 0 }}>{topic.text}</h3>
          {topic.imageUrl && (
            <img
              src={topic.imageUrl}
              alt=""
              style={{ maxWidth: "100%", borderRadius: "var(--radius-sm)", display: "block", marginBottom: 14 }}
            />
          )}
          {topic.description && (
            <p style={{ whiteSpace: "pre-line" }}>{topic.description}</p>
          )}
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

        <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
          <button className="btn outline" onClick={() => window.print()}>
            Print
          </button>
          <button className="btn outline" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
