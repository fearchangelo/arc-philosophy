import { useState } from "react";
import { Link } from "react-router-dom";
import { initials } from "../lib/initials";
import { AdminMemberDetails } from "./AdminMemberDetails";
import type { Membership } from "../lib/types";
import { locale, t } from "../i18n";

// Read-only profile view opened by clicking a member card in
// ChapterMembersPanel.tsx - Admins also see the member's full profile,
// groups and meetings (AdminMemberDetails), and get a promote/demote
// button here rather than in the roster grid itself, since that action
// deserves a confirming click-through, not a stray button next to 100
// avatars. "Suspend member" (canBan) is the Facilitator's/Admin's last
// resort: out of the group, and the account suspended across the app.
export function MemberProfileModal({
  member,
  admin,
  canBan,
  onClose,
  onPromote,
  onDemote,
  onBan,
  messageTo,
}: {
  member: Membership;
  admin: boolean;
  canBan?: boolean;
  onClose: () => void;
  onPromote: () => Promise<void>;
  onDemote: () => Promise<void>;
  onBan?: (reason: string) => Promise<void>;
  /** Where "Message" goes (ContactMembers with this member ticked) -
   *  omitted for yourself. */
  messageTo?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banning, setBanning] = useState(false);
  const [banReason, setBanReason] = useState("");

  async function handlePromote() {
    setBusy(true);
    setError(null);
    try {
      await onPromote();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("member.couldNotPromote"));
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
      setError(err instanceof Error ? err.message : t("member.couldNotDemote"));
      setBusy(false);
    }
  }

  async function handleBan() {
    if (!onBan) return;
    setBusy(true);
    setError(null);
    try {
      await onBan(banReason);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("member.couldNotBan"));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={admin ? "modal-card large" : "modal-card"}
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
          <h3 style={{ margin: 0 }}>{member.userName ?? t("roles.member")}</h3>
          {member.role === "leader" && (
            <span className="member-role">{t("roles.facilitator")}</span>
          )}
        </div>

        <div
          className="hint"
          style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 18 }}
        >
          <span>
            {t("member.joined", { date: new Date(member.joinedAt).toLocaleDateString(locale()) })}
          </span>
          <span>{t("member.meetingsAttended", { count: member.meetingsAttended ?? 0 })}</span>
        </div>

        {admin && <AdminMemberDetails sub={member.userId} onNavigate={onClose} />}

        {error && <p className="error">{error}</p>}

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {messageTo && (
            <Link className="btn" to={messageTo} onClick={onClose}>
              {t("member.message")}
            </Link>
          )}
          {admin &&
            (member.role === "leader" ? (
              <button className="btn outline" onClick={handleDemote} disabled={busy}>
                {busy ? t("member.removing") : t("member.removeFacilitator")}
              </button>
            ) : (
              <button className="btn" onClick={handlePromote} disabled={busy}>
                {busy ? t("member.promoting") : t("member.promote")}
              </button>
            ))}
          {canBan && onBan && !banning && (
            <button
              className="text-btn"
              style={{ color: "var(--danger)" }}
              onClick={() => setBanning(true)}
              disabled={busy}
            >
              {t("member.ban")}
            </button>
          )}
          {canBan && onBan && banning && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <p className="hint" style={{ margin: 0 }}>
                {t("member.banExplain")}
              </p>
              <textarea
                placeholder={t("member.reasonOptional")}
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                rows={2}
              />
              <div style={{ display: "flex", gap: 10 }}>
                <button
                  className="btn danger"
                  onClick={handleBan}
                  disabled={busy}
                  style={{ flex: 1 }}
                >
                  {busy ? t("member.banning") : t("member.confirmBan")}
                </button>
                <button className="btn outline" onClick={() => setBanning(false)} disabled={busy}>
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          )}
          <button className="btn outline" onClick={onClose} disabled={busy}>
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
