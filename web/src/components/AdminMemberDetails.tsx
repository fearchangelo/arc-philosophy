import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { AdminMemberDetail } from "../lib/types";
import { locale, roleLabel, t } from "../i18n";

const PAST_PREVIEW_COUNT = 5;

// The Admin-only part of a member's profile popup (GET /admin/users/{sub}):
// full name with email, every group they belong to, and their upcoming and
// past meetings. MemberProfileModal.tsx (a group's member list) shows all
// of it; AdminUserProfileModal.tsx (Users screen) already shows contact
// details and groups from its own row data, so it asks for meetings only.
// Every group/meeting links to its page; following one closes the popup.
export function AdminMemberDetails({
  sub,
  onNavigate,
  showProfile = true,
  showGroups = true,
}: {
  sub: string;
  onNavigate: () => void;
  showProfile?: boolean;
  showGroups?: boolean;
}) {
  const [detail, setDetail] = useState<AdminMemberDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pastExpanded, setPastExpanded] = useState(false);

  useEffect(() => {
    api
      .getAdminMemberDetail(sub)
      .then(setDetail)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : t("memberDetails.couldNotLoad")),
      );
  }, [sub]);

  if (error) return <p className="error">{error}</p>;
  if (!detail) return <p className="loading">{t("memberDetails.loading")}</p>;

  const { user, groups, upcoming, past } = detail;
  const visiblePast = pastExpanded ? past : past.slice(0, PAST_PREVIEW_COUNT);

  return (
    <div className="member-details">
      {showProfile && (
        <section>
          <h4>{t("nav.profile")}</h4>
          <dl className="member-facts">
            <dt>{t("editGroup.name")}</dt>
            <dd>{user.displayName}</dd>
            <dt>{t("auth.email")}</dt>
            <dd>{user.email || "—"}</dd>
            {user.phone && (
              <>
                <dt>{t("profile.phone")}</dt>
                <dd>{user.phone}</dd>
              </>
            )}
            <dt>{t("memberDetails.signedUp")}</dt>
            <dd>{user.createdAt ? new Date(user.createdAt).toLocaleDateString(locale()) : "—"}</dd>
            {user.isAdmin && (
              <>
                <dt>{t("users.role")}</dt>
                <dd>{t("roles.admin")}</dd>
              </>
            )}
          </dl>
        </section>
      )}

      {showGroups && (
        <section>
          <h4>
            {t("nav.groups")} ({groups.length})
          </h4>
          {groups.length === 0 ? (
            <p className="muted">{t("memberDetails.noGroups")}</p>
          ) : (
            <ul className="member-detail-list">
              {groups.map((g) => (
                <li key={g.chapterId}>
                  <Link to={`/chapters/${g.chapterId}`} onClick={onNavigate}>
                    {flagForCountryName(g.country)} {g.chapterName}
                  </Link>
                  <span className="distance">
                    {roleLabel(g.role)} &middot;{" "}
                    {t("memberDetails.joined", {
                      date: new Date(g.joinedAt).toLocaleDateString(locale()),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section>
        <h4>{t("memberDetails.upcoming", { count: upcoming.length })}</h4>
        {upcoming.length === 0 ? (
          <p className="muted">{t("memberDetails.noUpcoming")}</p>
        ) : (
          <ul className="member-detail-list">
            {upcoming.map((m) => (
              <li key={`${m.chapterId}:${m.date}`}>
                <Link to={`/chapters/${m.chapterId}/meetings/${m.date}`} onClick={onNavigate}>
                  {flagForCountryName(m.country)} {m.chapterName}
                </Link>
                <span className="distance">
                  {formatMeetingDate(m.date)} &middot; {formatTime12h(m.time)}
                  {m.facilitating && <> &middot; {t("memberDetails.facilitating")}</>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h4>{t("memberDetails.past", { count: past.length })}</h4>
        {past.length === 0 ? (
          <p className="muted">{t("pastMeetings.none")}</p>
        ) : (
          <>
            <ul className="member-detail-list">
              {visiblePast.map((m) => (
                <li key={`${m.chapterId}:${m.date}`}>
                  <Link to={`/chapters/${m.chapterId}/meetings/${m.date}`} onClick={onNavigate}>
                    {flagForCountryName(m.country)} {m.chapterName}
                  </Link>
                  <span className="distance">
                    {formatMeetingDate(m.date)}
                    {m.attendanceCount !== null && (
                      <> &middot; {t("meeting.attended", { count: m.attendanceCount })}</>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {past.length > PAST_PREVIEW_COUNT && (
              <button className="text-btn" onClick={() => setPastExpanded((v) => !v)}>
                {pastExpanded
                  ? t("common.showFewer")
                  : t("common.nMore", { count: past.length - PAST_PREVIEW_COUNT })}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
