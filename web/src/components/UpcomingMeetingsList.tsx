import { RsvpButton } from "./RsvpButton";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { formatTime12h } from "../lib/formatMeeting";
import { GoogleMapsLink } from "./GoogleMapsLink";
import type { Meeting, RsvpEntry } from "../lib/types";
import { locale, t, tn } from "../i18n";

function formatPillDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatFullDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// Both places this is used are for people new to a group: the soonest few
// dates are enough to pick from, and all 30 weeks of pills would push the
// rest of the page far down.
const MAX_PILLS = 8;

// The pill-date-selector + single expanded detail card, for
// OnboardingWelcome.tsx's "join a meeting" step and the signed-out/
// non-member preview gate (ChapterChat.tsx). A member's own view of a
// group's meetings is its Meetings screen (ChapterMeetings.tsx). onRsvp is omitted
// entirely for the non-member gate (no membership, nothing to RSVP to
// yet) - the detail card just hides the Attend/Withdraw button rather
// than rendering one that can't work.
export function UpcomingMeetingsList({
  meetings,
  chapterId,
  canModerate,
  onRsvp,
  onDecline,
  onCancelled,
  instructions,
  emptyMessage,
}: {
  meetings: Meeting[] | null;
  chapterId: string;
  canModerate: boolean;
  onRsvp?: (meeting: Meeting) => void;
  onDecline?: (meeting: Meeting) => void;
  onCancelled?: () => void;
  instructions?: string | null;
  emptyMessage?: string;
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Keeps a valid selection as meetings load/refresh - defaults to the
  // soonest upcoming one, and falls back to it again if the previously
  // selected date drops off the list (e.g. it just passed, or a moderator
  // deleted it).
  useEffect(() => {
    if (!meetings) return;
    setSelectedDate((prev) =>
      prev && meetings.some((m) => m.date === prev) ? prev : (meetings[0]?.date ?? null),
    );
  }, [meetings]);

  const selectedMeeting = meetings?.find((m) => m.date === selectedDate) ?? null;

  return (
    <>
      {!meetings && <p className="loading">{t("common.loading")}</p>}
      {meetings && meetings.length === 0 && (
        <p className="muted">{emptyMessage ?? t("meeting.noUpcomingScheduled")}</p>
      )}

      {meetings && meetings.length > 0 && (
        <div className="meeting-pills">
          {meetings.slice(0, MAX_PILLS).map((m) => (
            <button
              key={m.date}
              type="button"
              data-date={m.date}
              className={`meeting-pill${m.date === selectedDate ? " selected" : ""}`}
              onClick={() => setSelectedDate(m.date)}
            >
              {formatPillDate(m.date)} @ {formatTime12h(m.time)}
            </button>
          ))}
        </div>
      )}

      {selectedMeeting && (
        <MeetingDetailCard
          chapterId={chapterId}
          meeting={selectedMeeting}
          canModerate={canModerate}
          onRsvp={onRsvp}
          onDecline={onDecline}
          onCancelled={onCancelled}
          instructions={instructions}
        />
      )}
    </>
  );
}

function MeetingDetailCard({
  chapterId,
  meeting,
  canModerate,
  onRsvp,
  onDecline,
  onCancelled,
  instructions,
}: {
  chapterId: string;
  meeting: Meeting;
  canModerate: boolean;
  onRsvp?: (meeting: Meeting) => void;
  onDecline?: (meeting: Meeting) => void;
  onCancelled?: () => void;
  instructions?: string | null;
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // A Leader's manual override for this specific meeting, if set, else
  // whatever topic is live for this meeting's own week (see
  // handler.ts's GET .../meetings) - "TBD" only once both are absent.
  const topicName =
    (meeting.materialized ? meeting.topic : null) ?? meeting.effectiveTopic?.text ?? null;

  async function handleCancel() {
    setCanceling(true);
    setCancelError(null);
    try {
      await api.cancelMeeting(chapterId, meeting.date);
      setConfirmingCancel(false);
      onCancelled?.();
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : t("meeting.couldNotCancel"));
    } finally {
      setCanceling(false);
    }
  }

  return (
    <div className="meeting-detail-card">
      <div className="meeting-detail-header">
        <div>
          <strong>{formatFullDate(meeting.date)}</strong>
          <span className="distance"> &middot; {formatTime12h(meeting.time)}</span>
          <span className="distance"> &middot; {tn("meeting.rsvps", meeting.rsvpCount)}</span>
        </div>
        {onRsvp && meeting.facilitating && (
          <span className="pill">{t("meeting.youreFacilitating")}</span>
        )}
        {onRsvp && !meeting.facilitating && (
          <RsvpButton
            meeting={meeting}
            onClick={() => onRsvp(meeting)}
            onDecline={onDecline && (() => onDecline(meeting))}
            joinLabel={t("meeting.attend")}
            leaveLabel={t("meeting.withdraw")}
          />
        )}
      </div>

      <p className="hint" style={{ margin: "4px 0 0" }}>
        {t("meeting.topicLine", { topic: topicName ?? t("meeting.tbd") })}
      </p>

      {canModerate && (
        <RsvpListDisclosure key={meeting.date} chapterId={chapterId} meeting={meeting} />
      )}

      {/* Signed out, the API leaves the address empty
          (api/src/meetings/hide-location.ts). */}
      {!meeting.address && <p className="hint">{t("meeting.logInForLocation")}</p>}
      {meeting.address && (
        <div className="location-card">
          <div className="location-map">
            <iframe
              title={t("meeting.mapFor", { address: meeting.address })}
              src={`https://www.google.com/maps?q=${encodeURIComponent(meeting.address)}&output=embed`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
          <div className="location-info">
            {meeting.locationName && <strong>{meeting.locationName}</strong>}
            {meeting.locationName ? (
              <span className="hint">{meeting.address}</span>
            ) : (
              <strong>{meeting.address}</strong>
            )}
            <GoogleMapsLink address={meeting.address} />
            {instructions && (
              <p className="hint" style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>
                {instructions}
              </p>
            )}
            {meeting.instructions && (
              <p className="hint" style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>
                {meeting.instructions}
              </p>
            )}
          </div>
        </div>
      )}

      {canModerate && meeting.materialized && (
        <button
          className="text-btn"
          style={{ color: "var(--danger)", marginTop: 10 }}
          onClick={() => setConfirmingCancel(true)}
        >
          {t("meeting.cancelThis")}
        </button>
      )}
      {cancelError && <p className="error">{cancelError}</p>}

      <ConfirmDialog
        open={confirmingCancel}
        message={t("meeting.cancelConfirm")}
        confirmLabel={canceling ? t("meeting.canceling") : t("meeting.cancelMeeting")}
        danger
        busy={canceling}
        onConfirm={handleCancel}
        onCancel={() => setConfirmingCancel(false)}
      />
    </div>
  );
}

// Leader/Admin-only (api/src/http/handler.ts's requireLeaderOrAdmin) - the
// RSVP count above is visible to everyone, but who actually RSVP'd is
// oversight information, same tier as the member roster (SPEC.md's
// Meetings section). Fetched lazily on first expand, not alongside the
// meeting itself, since most visits to this card never open it.
export function RsvpListDisclosure({
  chapterId,
  meeting,
}: {
  chapterId: string;
  meeting: Meeting;
}) {
  const [open, setOpen] = useState(false);
  const [rsvps, setRsvps] = useState<RsvpEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && rsvps === null) {
      api
        .listRsvps(chapterId, meeting.date)
        .then(setRsvps)
        .catch((err: unknown) =>
          setError(err instanceof Error ? err.message : t("meeting.couldNotLoadRsvps")),
        );
    }
  }

  return (
    <div style={{ marginTop: 10 }}>
      <button className="text-btn" onClick={toggle}>
        {open ? t("meeting.hideRsvps") : t("meeting.viewRsvps")}
      </button>
      {open && (
        <div
          style={{
            fontSize: 13,
            background: "var(--surface)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-sm)",
            padding: 14,
            marginTop: 6,
          }}
        >
          {error && <p className="error">{error}</p>}
          {!error && !rsvps && <p className="loading">{t("common.loading")}</p>}
          {!error && rsvps && rsvps.length === 0 && <p className="muted">{t("meeting.noRsvps")}</p>}
          {!error && rsvps && rsvps.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {rsvps.map((r) => (
                <li key={r.userId}>
                  {r.userName}
                  {r.facilitator && (
                    <span className="muted"> &middot; {t("roles.facilitator")}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
