import type { Meeting } from "../lib/types";
import { t, tn } from "../i18n";

/** Going or on the waitlist - either way, the button takes them off. */
export function hasRsvpOrPlace(meeting: Meeting): boolean {
  return meeting.rsvped || meeting.waitlistPosition !== null;
}

// The member's RSVP action for a meeting (MeetingDetail.tsx,
// UpcomingMeetingsList.tsx) - plain Attend/Withdraw unless the meeting
// has spots, a waitlist or an RSVP cutoff (RsvpSettings), in which case it
// becomes Join waitlist / Leave waitlist / Full / RSVPs closed, with a
// line saying how many spots are left or where they are in line.
export function RsvpButton({
  meeting,
  onClick,
  busy,
  joinLabel,
  leaveLabel,
  onDecline,
}: {
  meeting: Meeting;
  onClick: () => void;
  busy?: boolean;
  joinLabel: string;
  leaveLabel: string;
  /** RSVP "No" - offered beside Attend until they've answered. */
  onDecline?: () => void;
}) {
  let label = joinLabel;
  let className = "btn";
  let disabled = Boolean(busy);
  let hint: string | null = null;

  if (meeting.waitlistPosition !== null) {
    label = t("rsvp.leaveWaitlist");
    className = "btn outline";
    hint = t("rsvp.onWaitlist", { position: meeting.waitlistPosition });
  } else if (meeting.rsvped) {
    label = leaveLabel;
    className = "btn outline";
  } else if (meeting.rsvpsClosed) {
    label = t("rsvp.closed");
    disabled = true;
  } else if (meeting.spotsLeft === 0) {
    if (meeting.rsvpSettings.waitlist) {
      label = t("rsvp.joinWaitlist");
      hint = tn("rsvp.fullWaiting", meeting.waitlistCount);
    } else {
      label = t("rsvp.full");
      disabled = true;
    }
  } else if (meeting.spotsLeft !== null) {
    hint = tn("rsvp.spotsLeft", meeting.spotsLeft);
  }
  const answered = meeting.rsvped || meeting.waitlistPosition !== null;
  if (!answered && meeting.declined) hint = t("rsvp.youreNotGoing");
  const showDecline = Boolean(onDecline) && !answered && !meeting.declined && !meeting.rsvpsClosed;

  return (
    <span
      style={{ display: "inline-flex", flexDirection: "column", alignItems: "inherit", gap: 4 }}
    >
      <button type="button" className={className} onClick={onClick} disabled={disabled}>
        {label}
      </button>
      {showDecline && (
        <button
          type="button"
          className="link-btn"
          style={{ marginTop: 0 }}
          onClick={onDecline}
          disabled={busy}
        >
          {t("rsvp.notGoing")}
        </button>
      )}
      {hint && (
        <span className="hint" style={{ fontSize: 12 }}>
          {hint}
        </span>
      )}
    </span>
  );
}
