import type { ReactNode } from "react";
import type { Meeting } from "../lib/types";
import { hasRsvpOrPlace } from "./RsvpButton";
import { t, tn } from "../i18n";

// The note shown with the RSVP button - spots left, waitlist position,
// "you're not going" - same rules as RsvpButton.tsx.
export function rsvpHint(meeting: Meeting): string | null {
  if (!hasRsvpOrPlace(meeting) && meeting.declined) return t("rsvp.youreNotGoing");
  if (meeting.waitlistPosition !== null) {
    return t("rsvp.onWaitlist", { position: meeting.waitlistPosition });
  }
  if (meeting.rsvped || meeting.rsvpsClosed) return null;
  if (meeting.spotsLeft === 0) {
    return meeting.rsvpSettings.waitlist ? tn("rsvp.fullWaiting", meeting.waitlistCount) : null;
  }
  return meeting.spotsLeft !== null ? tn("rsvp.spotsLeft", meeting.spotsLeft) : null;
}

// The "I'm going" bar for a meeting: sticky above the tab bar on a meeting's
// own page (MeetingDetail.tsx); `inline` puts it right under the meeting's
// card instead (group page, Next meetings). A full-width "I'm going" that turns green - "You're
// going · Cancel" - once RSVP'd, and an Add to calendar button beside it.
// Waitlist, full and closed follow RsvpButton.tsx. `instead` replaces the
// main button for someone who can't RSVP here (not a member / signed out).
export function MeetingActionBar({
  meeting,
  busy,
  onRsvp,
  onAddToCalendar,
  calendarDisabled,
  instead,
  inline = false,
}: {
  meeting: Meeting;
  busy?: boolean;
  onRsvp: () => void;
  onAddToCalendar: () => void;
  calendarDisabled?: boolean;
  instead?: ReactNode;
  /** Under the meeting card rather than stuck to the bottom of the screen. */
  inline?: boolean;
}) {
  let main: ReactNode;
  if (instead) {
    main = instead;
  } else if (meeting.facilitating) {
    main = <span className="cm-main cm-facilitating">{t("meeting.youreFacilitating")}</span>;
  } else {
    let label = t("meetings.imGoing");
    let className = "btn cm-main";
    let disabled = false;
    let going = false;
    if (meeting.waitlistPosition !== null) {
      label = t("rsvp.leaveWaitlist");
      className = "btn outline cm-main";
    } else if (meeting.rsvped) {
      label = t("meetings.goingCancel");
      className = "cm-main cm-going-btn";
      going = true;
    } else if (meeting.rsvpsClosed) {
      label = t("rsvp.closed");
      disabled = true;
    } else if (meeting.spotsLeft === 0) {
      label = meeting.rsvpSettings.waitlist ? t("rsvp.joinWaitlist") : t("rsvp.full");
      disabled = !meeting.rsvpSettings.waitlist;
    }
    main = (
      <button
        type="button"
        className={className}
        onClick={onRsvp}
        disabled={Boolean(busy) || disabled}
      >
        {going && (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        )}
        {label}
      </button>
    );
  }

  return (
    <div className={inline ? "cm-actionbar inline" : "cm-actionbar"}>
      {main}
      <button
        type="button"
        className="cm-calendar"
        onClick={onAddToCalendar}
        aria-label={t("meeting.addToCalendar")}
        title={t("meeting.addToCalendar")}
        disabled={calendarDisabled}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h18M12 14v4M10 16h4" />
        </svg>
      </button>
    </div>
  );
}
