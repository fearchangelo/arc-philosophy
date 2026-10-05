import { Link } from "react-router-dom";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import { tn } from "../i18n";

// A "your upcoming meeting" card - the whole card links to the meeting's
// own page (MeetingDetail.tsx), same clickable-anywhere UX as a chapter
// card (index.css's .link-row). Shared by Home.tsx ("Your upcoming
// meetings") and Profile.tsx ("Upcoming Meetings You're Attending") so the
// two don't drift into different UX for the same kind of row. The group
// name carries its country flag, same as a group row in "Your groups".
export function MeetingLinkRow({
  chapterId,
  chapterName,
  country,
  date,
  time,
  rsvpCount,
}: {
  chapterId: string;
  chapterName: string;
  country: string;
  date: string;
  time: string;
  rsvpCount: number;
}) {
  const flag = flagForCountryName(country);
  return (
    <li className="link-row">
      <Link to={`/chapters/${chapterId}/meetings/${date}`}>
        {flag ? `${flag} ` : ""}
        {chapterName}
      </Link>
      <span className="distance">
        {formatMeetingDate(date)} &middot; {formatTime12h(time)} &middot;{" "}
        {tn("meeting.rsvps", rsvpCount)}
      </span>
    </li>
  );
}
