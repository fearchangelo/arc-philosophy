import { api } from "./api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "./auth";

// Whether an RSVP about to be made is this member's first ever - no
// RSVP to any upcoming or past meeting in any group they belong to. Same
// signals Home.tsx uses for its "Get Started" checklist (step 3 and
// `graduated`), so "first ever" here means exactly "still onboarding"
// there. Checked before RSVPing, not after, for the same reason as
// ChapterChat.tsx's handleJoin. Admins never see the checklist, so
// they're never sent back to it.
export async function isFirstEverRsvp(): Promise<boolean> {
  const token = getIdToken();
  if (token && isAdminClaim(decodeClaims(token))) return false;
  const chapterIds = await api.getMyMemberships();
  const [upcoming, past] = await Promise.all([
    Promise.all(chapterIds.map((id) => api.listMeetings(id))),
    Promise.all(chapterIds.map((id) => api.listPastMeetings(id))),
  ]);
  return !upcoming.flat().some((m) => m.rsvped) && !past.flat().some((m) => m.rsvped);
}
