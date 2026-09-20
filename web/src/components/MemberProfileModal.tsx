import { useState } from "react";
import { initials } from "../lib/initials";
import type { Membership } from "../lib/types";

// Read-only profile view opened by clicking a member card in
// ChapterMembersPanel.tsx - Admins additionally get a promote/demote
// button here rather than in the roster grid itself, since that action
// deserves a confirming click-through, not a stray button next to 100
// avatars.
export function MemberProfileModal({
  member,
  admin,
  onClose,
  onPromote,
  onDemote,
}: {
  member: Membership;
  admin: boolean;
  onClose: () => void;
  onPromote: () => Promise<void>;
  onDemote: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePromote() {
    setBusy(true);
    setError(null);
    try {
      await onPromote();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not promote to Leader");
      setBusy(false);
    }
  }

  async function handleDemote() {
    setBusy(true);
    setError(null);
    try {
      await onDemote();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove as Leader");
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, marginBottom: 18 }}>
          {member.profilePictureUrl ? (
            <img
              src={member.profilePictureUrl}
              alt=""
              style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover" }}
            />
          ) : (
            <div
              className="member-avatar-placeholder"
              aria-hidden="true"
              style={{ width: 72, height: 72, fontSize: 24 }}
            >
              {initials(member.userName ?? "?")}
            </div>
          )}
          <h3 style={{ margin: 0 }}>{member.userName ?? "Member"}</h3>
          {member.role === "leader" && <span className="member-role">Leader</span>}
        </div>

        <div className="hint" style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 18 }}>
          <span>Joined {new Date(member.joinedAt).toLocaleDateString()}</span>
          <span>{member.meetingsAttended ?? 0} meeting(s) attended</span>
        </div>

        {error && <p className="error">{error}</p>}

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {admin &&
            (member.role === "leader" ? (
              <button className="btn outline" onClick={handleDemote} disabled={busy}>
                {busy ? "Removing…" : "Remove as Leader"}
              </button>
            ) : (
              <button className="btn" onClick={handlePromote} disabled={busy}>
                {busy ? "Promoting…" : "Promote to Leader"}
              </button>
            ))}
          <button className="btn outline" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
