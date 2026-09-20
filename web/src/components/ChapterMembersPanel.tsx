import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { MemberCard } from "./MemberCard";
import { MemberProfileModal } from "./MemberProfileModal";
import { RosterModal } from "./RosterModal";
import type { Membership } from "../lib/types";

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
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rosterModal, setRosterModal] = useState<"leaders" | "members" | null>(null);
  const [selected, setSelected] = useState<Membership | null>(null);

  function load() {
    api
      .listMembers(chapterId)
      .then(setMembers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }

  useEffect(load, [chapterId]);

  async function handlePromote(userId: string) {
    await api.appointLeader(chapterId, userId);
    load();
  }

  async function handleDemote(userId: string) {
    await api.removeLeader(chapterId, userId);
    load();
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
        <p className="loading">Loading&hellip;</p>
      </div>
    );
  }

  const leaders = members.filter((m) => m.role === "leader");
  const regularMembers = members.filter((m) => m.role === "member");

  return (
    <>
      <RosterSection
        title="Leaders"
        members={leaders}
        onSelect={setSelected}
        onShowAll={() => setRosterModal("leaders")}
      />
      <RosterSection
        title="Members"
        members={regularMembers}
        onSelect={setSelected}
        onShowAll={() => setRosterModal("members")}
      />

      {rosterModal && (
        <RosterModal
          title={rosterModal === "leaders" ? "Leaders" : "Members"}
          members={rosterModal === "leaders" ? leaders : regularMembers}
          onClose={() => setRosterModal(null)}
          onSelect={(m) => {
            setRosterModal(null);
            setSelected(m);
          }}
        />
      )}

      {selected && (
        <MemberProfileModal
          member={selected}
          admin={admin}
          onClose={() => setSelected(null)}
          onPromote={() => handlePromote(selected.userId)}
          onDemote={() => handleDemote(selected.userId)}
        />
      )}
    </>
  );
}
