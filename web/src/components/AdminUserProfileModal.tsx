import { useState } from "react";
import { Link } from "react-router-dom";
import { initials } from "../lib/initials";
import { flagForCountryName } from "../lib/countryCodes";
import { ConfirmDialog } from "./ConfirmDialog";
import { AdminMemberDetails } from "./AdminMemberDetails";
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
  onSetTestNewUser,
}: {
  user: AdminUserSummary;
  chaptersById: Map<string, ChapterSummary>;
  isSelf: boolean;
  onClose: () => void;
  onGrantAdmin: () => Promise<void>;
  onRevokeAdmin: () => Promise<void>;
  onSetTestNewUser: (value: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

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

  async function handleConfirmReset() {
    setBusy(true);
    setError(null);
    try {
      await onSetTestNewUser(true);
      setConfirmingReset(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset this account");
    } finally {
      setBusy(false);
    }
  }

  async function handleClearTestNewUser() {
    setBusy(true);
    setError(null);
    try {
      await onSetTestNewUser(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this account");
      setBusy(false);
    }
  }

  const leaderChapterIds = new Set(user.leaderChapterIds);
  const toChapters = (ids: string[]) =>
    ids.map((id) => chaptersById.get(id)).filter((c): c is ChapterSummary => Boolean(c));
  const leaderChapters = toChapters(user.leaderChapterIds);
  const memberChapters = toChapters(user.chapterIds.filter((id) => !leaderChapterIds.has(id)));

  return (
    <>
      <div className="modal-backdrop" onClick={onClose}>
        <div
          className="modal-card large"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 10,
              marginBottom: 18,
            }}
          >
            {user.profilePictureUrl ? (
              <img
                src={user.profilePictureUrl}
                alt=""
                style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover" }}
              />
            ) : (
              <div
                className="member-avatar-placeholder"
                aria-hidden="true"
                style={{ width: 72, height: 72, fontSize: 24 }}
              >
                {initials(user.displayName)}
              </div>
            )}
            <h3 style={{ margin: 0 }}>{user.displayName}</h3>
            {user.isAdmin && <span className="admin-badge">Admin</span>}
            {user.testNewUser && <span className="admin-badge">Test New User</span>}
          </div>

          <div
            className="hint"
            style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 14 }}
          >
            {user.email && <span>{user.email}</span>}
            {user.phone && <span>{user.phone}</span>}
            <span>
              Joined {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—"}
            </span>
            <span>{user.meetingsAttended} meeting(s) attended</span>
          </div>

          {leaderChapters.length > 0 && (
            <>
              <p style={{ fontWeight: 700, fontSize: 13, margin: "0 0 8px" }}>
                Facilitator ({leaderChapters.length})
              </p>
              <ul className="chapter-list" style={{ marginBottom: 18 }}>
                {leaderChapters.map((c) => (
                  <li key={c.id} className="link-row">
                    <Link to={`/chapters/${c.id}`} onClick={onClose}>
                      {flagForCountryName(c.country)} {c.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}

          <p style={{ fontWeight: 700, fontSize: 13, margin: "0 0 8px" }}>
            Member ({memberChapters.length})
          </p>
          {memberChapters.length === 0 && (
            <p className="muted" style={{ marginBottom: 18 }}>
              Not a plain member of any other group.
            </p>
          )}
          {memberChapters.length > 0 && (
            <ul className="chapter-list" style={{ marginBottom: 18 }}>
              {memberChapters.map((c) => (
                <li key={c.id} className="link-row">
                  <Link to={`/chapters/${c.id}`} onClick={onClose}>
                    {flagForCountryName(c.country)} {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {/* Contact details and groups are already above, from this row's
              own data - only the meetings come from the detail endpoint. */}
          <AdminMemberDetails
            sub={user.sub}
            onNavigate={onClose}
            showProfile={false}
            showGroups={false}
          />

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
            {user.testNewUser ? (
              <button
                className="btn outline"
                onClick={handleClearTestNewUser}
                disabled={busy}
                title="Clears the marker only - doesn't restore what was removed"
              >
                {busy ? "Saving…" : "Clear Test New User"}
              </button>
            ) : (
              <button
                className="btn outline"
                onClick={() => setConfirmingReset(true)}
                disabled={busy || isSelf}
                title={isSelf ? "You can't reset your own account" : undefined}
              >
                Set as Test New User
              </button>
            )}
            <button className="btn outline" onClick={onClose} disabled={busy}>
              Close
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmingReset}
        message={`Reset ${user.displayName} to a new user? This removes them from every group they've joined and cancels their upcoming RSVPs - it can't be undone.`}
        confirmLabel={busy ? "Resetting…" : "Reset Account"}
        danger
        busy={busy}
        onConfirm={handleConfirmReset}
        onCancel={() => setConfirmingReset(false)}
      />
    </>
  );
}
