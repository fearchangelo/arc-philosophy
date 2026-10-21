import { firstNameLastInitial, initials } from "../lib/initials";
import type { Membership } from "../lib/types";
import { t } from "../i18n";

// Shared by ChapterMembersPanel.tsx's preview grid and RosterModal.tsx's
// full grid, so a member always looks and behaves the same regardless of
// which one it's rendered in. Names show as "First L.", like chat and the
// Facilitators panel - never the full last name.
export function MemberCard({ member, onClick }: { member: Membership; onClick: () => void }) {
  return (
    <button className="member-card" type="button" onClick={onClick}>
      {member.profilePictureUrl ? (
        <img className="member-avatar" src={member.profilePictureUrl} alt="" />
      ) : (
        <div className="member-avatar-placeholder" aria-hidden="true">
          {initials(member.userName ?? "?")}
        </div>
      )}
      <span className="member-name">
        {member.userName ? firstNameLastInitial(member.userName) : t("roles.member")}
      </span>
    </button>
  );
}
