import { Link } from "react-router-dom";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";

// A "your upcoming meeting" card - the whole card links to the meeting's
// own page (MeetingDetail.tsx), same clickable-anywhere UX as a chapter
// card (index.css's .link-row). Shared by Home.tsx ("Your upcoming
// meetings") and Profile.tsx ("Upcoming Meetings You're Attending") so the
// two don't drift into different UX for the same kind of row.
export function MeetingLinkRow({
  chapterId,
  chapterName,
  date,
  time,
  rsvpCount,
}: {
  chapterId: string;
  chapterName: string;
  date: string;
  time: string;
  rsvpCount: number;
}) {
  return (
    <li className="link-row">
      <Link to={`/chapters/${chapterId}/meetings/${date}`}>{chapterName}</Link>
      <span className="distance">
        {formatMeetingDate(date)} &middot; {formatTime12h(time)} &middot; {rsvpCount} RSVP
        {rsvpCount === 1 ? "" : "s"}
      </span>
    </li>
  );
}
