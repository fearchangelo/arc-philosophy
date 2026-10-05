import { useState } from "react";
import type { Membership } from "../lib/types";
import { MemberCard } from "./MemberCard";
import { t } from "../i18n";

// The "+N more" destination from ChapterMembersPanel.tsx's preview grid -
// the full roster (Leaders or Members) in one scrollable overlay with a
// name filter, since a 100-member chapter's full grid doesn't belong
// inline on the chat page.
export function RosterModal({
  title,
  members,
  onClose,
  onSelect,
}: {
  title: string;
  members: Membership[];
  onClose: () => void;
  onSelect: (member: Membership) => void;
}) {
  const [filter, setFilter] = useState("");
  const visible = members.filter((m) =>
    (m.userName ?? t("roles.member")).toLowerCase().includes(filter.trim().toLowerCase()),
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card large"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="page-header">
          <h3 style={{ margin: 0 }}>
            {title} ({members.length})
          </h3>
          <button className="mute-btn" onClick={onClose}>
            {t("common.close")}
          </button>
        </div>
        <input
          placeholder={t("groups.filterByName")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ width: "100%", marginBottom: 16 }}
        />
        {visible.length === 0 && <p className="muted">{t("roster.noMatch")}</p>}
        {visible.length > 0 && (
          <div className="member-grid">
            {visible.map((m) => (
              <MemberCard key={m.userId} member={m} onClick={() => onSelect(m)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
