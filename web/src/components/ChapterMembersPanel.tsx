import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Membership } from "../lib/types";

// Embedded directly on the chapter chat page (Leader/Admin-only, same
// tier as the RSVP list) rather than behind a separate link - shows the
// roster at a glance the same way TopicBanner/MeetingsPanel show their
// own content inline.
export function ChapterMembersPanel({ chapterId }: { chapterId: string }) {
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listMembers(chapterId)
      .then(setMembers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [chapterId]);

  return (
    <div className="admin-panel">
      <h3>Members{members ? ` (${members.length})` : ""}</h3>
      {error && <p className="error">{error}</p>}
      {!members && !error && <p style={{ color: "var(--muted)" }}>Loading&hellip;</p>}
      {members && members.length === 0 && <p style={{ color: "var(--muted)" }}>No members yet.</p>}
      {members && members.length > 0 && (
        <div className="member-grid">
          {members.map((m) => (
            <div className="member-card" key={m.userId}>
              {m.profilePictureUrl ? (
                <img className="member-avatar" src={m.profilePictureUrl} alt={m.userName ?? "Member"} />
              ) : (
                <div className="member-avatar-placeholder" aria-hidden="true">
                  {(m.userName ?? "?").charAt(0).toUpperCase()}
                </div>
              )}
              <span className="member-name">
                {m.userName ?? "Member"}
                {m.role === "leader" && <span className="member-role">Leader</span>}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
