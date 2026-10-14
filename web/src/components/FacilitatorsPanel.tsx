import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { initials } from "../lib/initials";
import type { Facilitator } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// Who runs this group, for any signed-in visitor - joined or not
// (ChapterChat.tsx renders it for everyone except Facilitators/Admins,
// whose ChapterMembersPanel already has its own Facilitators section).
// Names come as "First L." from GET .../facilitators; display-only cards,
// same look as the roster's MemberCard but not clickable.
export function FacilitatorsPanel({ chapterId }: { chapterId: string }) {
  const [facilitators, setFacilitators] = useState<Facilitator[] | null>(null);

  usePageLoading(!facilitators);
  useEffect(() => {
    api
      .listFacilitators(chapterId)
      .then(setFacilitators)
      .catch(() => setFacilitators([]));
  }, [chapterId]);

  if (!facilitators) return null;

  return (
    <div className="admin-panel">
      <h3>{t("group.facilitatorsCount", { count: facilitators.length })}</h3>
      {facilitators.length === 0 ? (
        <p className="muted">{t("group.noFacilitator")}</p>
      ) : (
        <div className="member-grid">
          {facilitators.map((f) => (
            <div key={f.userId} className="member-card static">
              {f.profilePictureUrl ? (
                <img className="member-avatar" src={f.profilePictureUrl} alt="" />
              ) : (
                <div className="member-avatar-placeholder" aria-hidden="true">
                  {initials(f.userName)}
                </div>
              )}
              <span className="member-name">{f.userName}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
