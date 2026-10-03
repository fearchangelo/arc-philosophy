import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { AdminMemberDetail } from "../lib/types";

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
        setError(err instanceof Error ? err.message : "Could not load this member's details"),
      );
  }, [sub]);

  if (error) return <p className="error">{error}</p>;
  if (!detail) return <p className="loading">Loading member details&hellip;</p>;

  const { user, groups, upcoming, past } = detail;
  const visiblePast = pastExpanded ? past : past.slice(0, PAST_PREVIEW_COUNT);

  return (
    <div className="member-details">
      {showProfile && (
        <section>
          <h4>Profile</h4>
          <dl className="member-facts">
            <dt>Name</dt>
            <dd>{user.displayName}</dd>
            <dt>Email</dt>
            <dd>{user.email || "—"}</dd>
            {user.phone && (
              <>
                <dt>Phone</dt>
                <dd>{user.phone}</dd>
              </>
            )}
            <dt>Signed up</dt>
            <dd>{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—"}</dd>
            {user.isAdmin && (
              <>
                <dt>Role</dt>
                <dd>Admin</dd>
              </>
            )}
          </dl>
        </section>
      )}

      {showGroups && (
        <section>
          <h4>Groups ({groups.length})</h4>
          {groups.length === 0 ? (
            <p className="muted">Not a member of any group.</p>
          ) : (
            <ul className="member-detail-list">
              {groups.map((g) => (
                <li key={g.chapterId}>
                  <Link to={`/chapters/${g.chapterId}`} onClick={onNavigate}>
                    {flagForCountryName(g.country)} {g.chapterName}
                  </Link>
                  <span className="distance">
                    {g.role === "leader" ? "Facilitator" : "Member"} &middot; joined{" "}
                    {new Date(g.joinedAt).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section>
        <h4>Upcoming meetings ({upcoming.length})</h4>
        {upcoming.length === 0 ? (
          <p className="muted">Not attending any upcoming meetings.</p>
        ) : (
          <ul className="member-detail-list">
            {upcoming.map((m) => (
              <li key={`${m.chapterId}:${m.date}`}>
                <Link to={`/chapters/${m.chapterId}/meetings/${m.date}`} onClick={onNavigate}>
                  {flagForCountryName(m.country)} {m.chapterName}
                </Link>
                <span className="distance">
                  {formatMeetingDate(m.date)} &middot; {formatTime12h(m.time)}
                  {m.facilitating && <> &middot; Facilitating</>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h4>Past meetings ({past.length})</h4>
        {past.length === 0 ? (
          <p className="muted">No past meetings yet.</p>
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
                    {m.attendanceCount !== null && <> &middot; {m.attendanceCount} attended</>}
                  </span>
                </li>
              ))}
            </ul>
            {past.length > PAST_PREVIEW_COUNT && (
              <button className="mute-btn" onClick={() => setPastExpanded((v) => !v)}>
                {pastExpanded ? "Show fewer" : `+${past.length - PAST_PREVIEW_COUNT} more…`}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
