import { useState } from "react";
import { Link } from "react-router-dom";
import { initials } from "../lib/initials";
import { flagForCountryName } from "../lib/countryCodes";
import { ConfirmDialog } from "./ConfirmDialog";
import { AdminMemberDetails } from "./AdminMemberDetails";
import { api } from "../lib/api";
import { downloadJson, exportFilename } from "../lib/personalData";
import type { AdminUserSummary, ChapterSummary } from "../lib/types";
import { locale, t } from "../i18n";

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
  onDeleted,
}: {
  user: AdminUserSummary;
  chaptersById: Map<string, ChapterSummary>;
  isSelf: boolean;
  onClose: () => void;
  onGrantAdmin: () => Promise<void>;
  onRevokeAdmin: () => Promise<void>;
  onSetTestNewUser: (value: boolean) => Promise<void>;
  /** After the account is deleted - drop it from the list. */
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // A subject access request that arrived by email (privacy@...): the
  // same file the member could download themselves.
  async function handleExport() {
    setBusy(true);
    setError(null);
    try {
      downloadJson(await api.exportMemberData(user.sub), exportFilename(user.displayName));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("privacy.couldNotExport"));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    setBusy(true);
    setError(null);
    try {
      await api.deleteMemberAccount(user.sub);
      setConfirmingDelete(false);
      onDeleted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("privacy.couldNotDelete"));
      setBusy(false);
      setConfirmingDelete(false);
    }
  }

  async function handleGrant() {
    setBusy(true);
    setError(null);
    try {
      await onGrantAdmin();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("adminUser.couldNotGrant"));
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
      setError(err instanceof Error ? err.message : t("adminUser.couldNotRevoke"));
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
      setError(err instanceof Error ? err.message : t("adminUser.couldNotReset"));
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
      setError(err instanceof Error ? err.message : t("adminUser.couldNotUpdate"));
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
            {user.isAdmin && <span className="admin-badge">{t("roles.admin")}</span>}
            {user.testNewUser && <span className="admin-badge">{t("users.testNewUser")}</span>}
          </div>

          <div
            className="hint"
            style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 14 }}
          >
            {user.email && <span>{user.email}</span>}
            {user.phone && <span>{user.phone}</span>}
            <span>
              {t("member.joined", {
                date: user.createdAt ? new Date(user.createdAt).toLocaleDateString(locale()) : "—",
              })}
            </span>
            {user.signUpPlatform && (
              <span>
                {t("member.signedUpOn", { platform: t(`platform.${user.signUpPlatform}`) })}
              </span>
            )}
            <span>{t("member.meetingsAttended", { count: user.meetingsAttended })}</span>
          </div>

          {leaderChapters.length > 0 && (
            <>
              <p style={{ fontWeight: 700, fontSize: 13, margin: "0 0 8px" }}>
                {t("roles.facilitator")} ({leaderChapters.length})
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
            {t("roles.member")} ({memberChapters.length})
          </p>
          {memberChapters.length === 0 && (
            <p className="muted" style={{ marginBottom: 18 }}>
              {t("adminUser.noOtherGroups")}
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
                title={isSelf ? t("adminUser.cantRevokeSelf") : undefined}
              >
                {busy ? t("member.removing") : t("adminUser.removeAdmin")}
              </button>
            ) : (
              <button className="btn" onClick={handleGrant} disabled={busy}>
                {busy ? t("common.saving") : t("adminUser.makeAdmin")}
              </button>
            )}
            {user.testNewUser ? (
              <button
                className="btn outline"
                onClick={handleClearTestNewUser}
                disabled={busy}
                title={t("adminUser.clearTestHint")}
              >
                {busy ? t("common.saving") : t("adminUser.clearTest")}
              </button>
            ) : (
              <button
                className="btn outline"
                onClick={() => setConfirmingReset(true)}
                disabled={busy || isSelf}
                title={isSelf ? t("adminUser.cantResetSelf") : undefined}
              >
                {t("adminUser.setTest")}
              </button>
            )}
            <button className="btn outline" onClick={handleExport} disabled={busy}>
              {t("privacy.exportMember")}
            </button>
            <button
              className="btn outline"
              style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
              onClick={() => setConfirmingDelete(true)}
              disabled={busy || isSelf}
              title={isSelf ? t("privacy.cantDeleteSelf") : undefined}
            >
              {t("privacy.deleteMember")}
            </button>
            <button className="btn outline" onClick={onClose} disabled={busy}>
              {t("common.close")}
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmingReset}
        message={t("adminUser.resetConfirm", { name: user.displayName })}
        confirmLabel={busy ? t("adminUser.resetting") : t("adminUser.reset")}
        danger
        busy={busy}
        onConfirm={handleConfirmReset}
        onCancel={() => setConfirmingReset(false)}
      />
      <ConfirmDialog
        open={confirmingDelete}
        message={t("privacy.deleteMemberConfirm", { name: user.displayName })}
        confirmLabel={busy ? t("privacy.deleting") : t("privacy.deleteForever")}
        danger
        busy={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmingDelete(false)}
      />
    </>
  );
}
