import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import { ConfirmDialog } from "./ConfirmDialog";
import { MemberCard } from "./MemberCard";
import { MemberProfileModal } from "./MemberProfileModal";
import { RosterModal } from "./RosterModal";
import type { BannedMember, Membership, Report } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// 9, not 10 - the 10th grid slot is the "+N more" tile itself, so a full
// preview page (5 columns wide at this panel's usual width) reads as a
// complete 2-row grid rather than 8 people plus an oddly floating link
// underneath.
const PREVIEW_COUNT = 9;

function RosterSection({
  title,
  members,
  onSelect,
  onShowAll,
}: {
  title: string;
  members: Membership[];
  onSelect: (member: Membership) => void;
  onShowAll: () => void;
}) {
  const preview = members.slice(0, PREVIEW_COUNT);
  const remaining = members.length - PREVIEW_COUNT;
  return (
    <div className="admin-panel">
      <h3>
        {title} ({members.length})
      </h3>
      {members.length === 0 && <p className="muted">No {title.toLowerCase()} yet.</p>}
      {members.length > 0 && (
        <div className="member-grid">
          {preview.map((m) => (
            <MemberCard key={m.userId} member={m} onClick={() => onSelect(m)} />
          ))}
          {remaining > 0 && (
            <button className="member-card" type="button" onClick={onShowAll}>
              <div className="member-avatar-placeholder" aria-hidden="true">
                &hellip;
              </div>
              <span className="member-name">+{remaining} more</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Embedded directly on the chapter chat page (Leader/Admin-only, same
// tier as the RSVP list) rather than behind a separate link - shows the
// roster at a glance the same way TopicBanner/MeetingsPanel show their
// own content inline. Split into a Leaders pane and a Members pane (each
// previews a handful with a "+N more" into the full, filterable
// RosterModal) since a 100-member chapter can't reasonably show its whole
// roster inline.
export function ChapterMembersPanel({ chapterId, admin }: { chapterId: string; admin: boolean }) {
  const flags = useFeatureFlags();
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rosterModal, setRosterModal] = useState<"leaders" | "members" | null>(null);
  const [selected, setSelected] = useState<Membership | null>(null);
  const [banned, setBanned] = useState<BannedMember[] | null>(null);
  const [reports, setReports] = useState<Report[] | null>(null);
  const [reportBusyId, setReportBusyId] = useState<string | null>(null);
  const [unbanning, setUnbanning] = useState<BannedMember | null>(null);
  const token = getIdToken();
  const myId = token ? decodeClaims(token).sub : "";

  function load() {
    api
      .listMembers(chapterId)
      .then(setMembers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }

  const loadBanned = useCallback(() => {
    api
      .listBanned(chapterId)
      .then(setBanned)
      .catch(() => {});
  }, [chapterId]);

  const loadReports = useCallback(() => {
    api
      .listReports(chapterId)
      .then(setReports)
      .catch(() => {});
  }, [chapterId]);

  usePageLoading(!members && !error);
  useEffect(load, [chapterId]);
  useEffect(loadBanned, [loadBanned]);
  useEffect(() => {
    if (flags.reporting) loadReports();
  }, [flags.reporting, loadReports]);

  async function handlePromote(userId: string) {
    await api.appointLeader(chapterId, userId);
    load();
  }

  async function handleDemote(userId: string) {
    await api.removeLeader(chapterId, userId);
    load();
  }

  async function handleBan(userId: string, reason: string) {
    await api.banMember(chapterId, userId, reason || undefined);
    load();
    loadBanned();
  }

  async function handleUnban(userId: string) {
    setUnbanning(null);
    try {
      await api.unbanMember(chapterId, userId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    loadBanned();
  }

  async function handleResolveReport(id: string) {
    setReportBusyId(id);
    try {
      await api.resolveReport(chapterId, id);
      loadReports();
    } finally {
      setReportBusyId(null);
    }
  }

  if (error) {
    return (
      <div className="admin-panel">
        <p className="error">{error}</p>
      </div>
    );
  }

  if (!members) {
    return (
      <div className="admin-panel">
        <p className="loading">{t("common.loading")}</p>
      </div>
    );
  }

  const leaders = members.filter((m) => m.role === "leader");
  const regularMembers = members.filter((m) => m.role === "member");

  return (
    <>
      <RosterSection
        title={t("group.facilitators")}
        members={leaders}
        onSelect={setSelected}
        onShowAll={() => setRosterModal("leaders")}
      />
      <RosterSection
        title={t("group.members")}
        members={regularMembers}
        onSelect={setSelected}
        onShowAll={() => setRosterModal("members")}
      />

      {banned && banned.length > 0 && (
        <div className="admin-panel">
          <h3>{t("group.bannedCount", { count: banned.length })}</h3>
          <ul className="chapter-list">
            {banned.map((b) => (
              <li
                key={b.userId}
                style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    width: "100%",
                    gap: 12,
                  }}
                >
                  <strong>{b.userName}</strong>
                  {admin && (
                    <button className="text-btn" onClick={() => setUnbanning(b)}>
                      {t("group.unban")}
                    </button>
                  )}
                </div>
                {b.reason && <span className="hint">{b.reason}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {flags.reporting && reports && reports.filter((r) => r.status === "open").length > 0 && (
        <div className="admin-panel">
          <h3>
            {t("group.reportsOpen", { count: reports.filter((r) => r.status === "open").length })}
          </h3>
          <ul className="chapter-list">
            {reports
              .filter((r) => r.status === "open")
              .map((r) => (
                <li
                  key={r.id}
                  style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      width: "100%",
                      gap: 12,
                    }}
                  >
                    <strong>{r.reportedUserName}</strong>
                    <span className="distance">
                      {t("group.reportedBy", { name: r.reportedByName })}
                    </span>
                  </div>
                  <span className="hint">{r.reason}</span>
                  <button
                    className="text-btn"
                    disabled={reportBusyId === r.id}
                    onClick={() => handleResolveReport(r.id)}
                  >
                    {t("group.markResolved")}
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}

      {rosterModal && (
        <RosterModal
          title={rosterModal === "leaders" ? t("group.facilitators") : t("group.members")}
          members={rosterModal === "leaders" ? leaders : regularMembers}
          onClose={() => setRosterModal(null)}
          onSelect={(m) => {
            setRosterModal(null);
            setSelected(m);
          }}
        />
      )}

      <ConfirmDialog
        open={unbanning !== null}
        message={t("group.unbanConfirm", { name: unbanning?.userName ?? "" })}
        confirmLabel={t("group.unban")}
        onConfirm={() => unbanning && void handleUnban(unbanning.userId)}
        onCancel={() => setUnbanning(null)}
      />

      {selected && (
        <MemberProfileModal
          member={selected}
          admin={admin}
          // Never yourself; a co-Facilitator only if you're an Admin
          // (the API refuses the rest too - routes/chapters.ts).
          canBan={selected.userId !== myId && (admin || selected.role !== "leader")}
          onClose={() => setSelected(null)}
          onPromote={() => handlePromote(selected.userId)}
          onDemote={() => handleDemote(selected.userId)}
          onBan={(reason) => handleBan(selected.userId, reason)}
          messageTo={
            selected.userId !== myId
              ? `/chapters/${chapterId}/contact?to=${encodeURIComponent(selected.userId)}`
              : undefined
          }
        />
      )}
    </>
  );
}
