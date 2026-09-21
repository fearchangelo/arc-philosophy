import { useState } from "react";
import { Link } from "react-router-dom";
import { initials } from "../lib/initials";
import { flagForCountryName } from "../lib/countryCodes";
import type { AdminUserSummary, ChapterSummary } from "../lib/types";

// Opened by clicking a row on the User Management screen (AdminUsers.tsx).
// Promote/demote-Admin lives here rather than as an inline row action -
// granting/revoking the single global Admin tier deserves a confirming
// click-through, not a stray link next to dozens of names.
export function AdminUserProfileModal({
  user,
  chaptersById,
  isSelf,
  onClose,
  onGrantAdmin,
  onRevokeAdmin,
}: {
  user: AdminUserSummary;
  chaptersById: Map<string, ChapterSummary>;
  isSelf: boolean;
  onClose: () => void;
  onGrantAdmin: () => Promise<void>;
  onRevokeAdmin: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGrant() {
    setBusy(true);
    setError(null);
    try {
      await onGrantAdmin();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not grant Admin");
      setBusy(false);
    }
  }

  async function handleRevoke() {
    setBusy(true);
    setError(null);
    try {
      await onRevokeAdmin();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove Admin");
      setBusy(false);
    }
  }

  const chapters = user.chapterIds.map((id) => chaptersById.get(id)).filter((c): c is ChapterSummary => Boolean(c));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, marginBottom: 18 }}>
          <div className="member-avatar-placeholder" aria-hidden="true" style={{ width: 72, height: 72, fontSize: 24 }}>
            {initials(user.displayName)}
          </div>
          <h3 style={{ margin: 0 }}>{user.displayName}</h3>
          <div style={{ display: "flex", gap: 6 }}>
            {user.isAdmin && <span className="admin-badge">Admin</span>}
            {user.isLeader && <span className="member-role">Leader</span>}
          </div>
        </div>

        <div className="hint" style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 14 }}>
          {user.email && <span>{user.email}</span>}
          <span>Joined {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—"}</span>
          <span>{user.meetingsAttended} meeting(s) attended</span>
        </div>

        <p style={{ fontWeight: 700, fontSize: 13, margin: "0 0 8px" }}>Chapters ({chapters.length})</p>
        {chapters.length === 0 && <p className="muted" style={{ marginBottom: 18 }}>Hasn&rsquo;t joined any yet.</p>}
        {chapters.length > 0 && (
          <ul className="chapter-list" style={{ marginBottom: 18 }}>
            {chapters.map((c) => (
              <li key={c.id} className="link-row">
                <Link to={`/chapters/${c.id}`} onClick={onClose}>
                  {flagForCountryName(c.country)} {c.name}
                </Link>
              </li>
            ))}
          </ul>
        )}

        {error && <p className="error">{error}</p>}

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {user.isAdmin ? (
            <button
              className="btn outline"
              onClick={handleRevoke}
              disabled={busy || isSelf}
              title={isSelf ? "You can't remove your own Admin access" : undefined}
            >
              {busy ? "Removing…" : "Remove Admin"}
            </button>
          ) : (
            <button className="btn" onClick={handleGrant} disabled={busy}>
              {busy ? "Saving…" : "Make Admin"}
            </button>
          )}
          <button className="btn outline" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
