import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import { useTopicCatalog } from "../lib/useTopicCatalog";
import { UpcomingMeetingsList } from "./UpcomingMeetingsList";
import type { Meeting } from "../lib/types";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function MeetingsPanel({
  chapterId,
  canModerate,
  defaultAddress,
  instructions,
}: {
  chapterId: string;
  canModerate: boolean;
  /** Chapter.defaultMeetingAddress/meetingInstructions - passed down once
   *  ChapterChat.tsx's own chapter fetch resolves, which is usually after
   *  this component has already mounted (see the effect below). */
  defaultAddress?: string | null;
  instructions?: string | null;
}) {
  const navigate = useNavigate();
  const flags = useFeatureFlags();
  const catalog = useTopicCatalog(canModerate);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recurrenceForm, setRecurrenceForm] = useState({
    dayOfWeek: "4",
    time: "19:00",
    address: "",
    intervalWeeks: "1",
    startDate: new Date().toISOString().slice(0, 10),
    alternates: false,
    alternateDayOfWeek: "3",
    instructions: "",
  });
  const [manualForm, setManualForm] = useState({
    date: "",
    time: "19:00",
    address: "",
    topic: "",
    instructions: "",
  });
  // Collapsed by default - these two forms used to sit permanently open
  // under the upcoming-meetings list, which most visits to this panel
  // never touch (they're just checking what's scheduled).
  const [schedulingOpen, setSchedulingOpen] = useState(false);

  // Pre-fills the address once the chapter's default is known, but only
  // while the field is still untouched - defaultAddress usually arrives a
  // beat after mount (see the prop comment above), and this must never
  // clobber something a Leader already started typing.
  useEffect(() => {
    if (!defaultAddress) return;
    setRecurrenceForm((f) => (f.address ? f : { ...f, address: defaultAddress }));
    setManualForm((f) => (f.address ? f : { ...f, address: defaultAddress }));
  }, [defaultAddress]);

  // Loads the chapter's current recurrence rule (if any) into the form the
  // first time a Leader/Admin opens the scheduling panel, so editing an
  // existing series starts from what's actually saved instead of blank
  // defaults.
  useEffect(() => {
    if (!schedulingOpen) return;
    api
      .getRecurrence(chapterId)
      .then((rule) => {
        if (!rule) return;
        setRecurrenceForm({
          dayOfWeek: String(rule.dayOfWeek),
          time: rule.time,
          address: rule.address,
          intervalWeeks: String(rule.intervalWeeks ?? 1),
          startDate: rule.startDate ?? new Date().toISOString().slice(0, 10),
          alternates: rule.alternateDayOfWeek != null,
          alternateDayOfWeek: String(rule.alternateDayOfWeek ?? 3),
          instructions: rule.instructions ?? "",
        });
      })
      .catch(() => {});
  }, [schedulingOpen, chapterId]);

  async function refresh() {
    try {
      setMeetings(await api.listMeetings(chapterId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load meetings");
    }
  }

  useEffect(() => {
    refresh();
  }, [chapterId]);

  async function handleRsvp(meeting: Meeting) {
    try {
      if (meeting.rsvped) {
        await api.cancelRsvp(chapterId, meeting.date);
      } else {
        const firstEver = await isFirstEverRsvp();
        await api.rsvp(chapterId, meeting.date);
        if (firstEver) {
          // First RSVP ever -> back to Home's "Get Started" checklist, which
          // now shows step 3 done (same pattern as ChapterChat.tsx's
          // first-group join).
          navigate("/");
          return;
        }
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update RSVP");
    }
  }

  async function handleSetRecurrence(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.setRecurrence(chapterId, {
        dayOfWeek: Number(recurrenceForm.dayOfWeek),
        time: recurrenceForm.time,
        address: recurrenceForm.address,
        intervalWeeks: Number(recurrenceForm.intervalWeeks),
        startDate: recurrenceForm.startDate,
        alternateDayOfWeek: recurrenceForm.alternates
          ? Number(recurrenceForm.alternateDayOfWeek)
          : null,
        instructions: recurrenceForm.instructions || null,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not set recurring meeting");
    }
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createMeeting(
        chapterId,
        manualForm.date,
        manualForm.time,
        manualForm.address,
        manualForm.topic || undefined,
        manualForm.instructions || null,
      );
      setManualForm({ date: "", time: "19:00", address: "", topic: "", instructions: "" });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create meeting");
    }
  }

  return (
    <div className="admin-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h3>Upcoming Meetings</h3>
        <Link to="/guide" className="mute-btn">
          New here? See the Meetup Guide
        </Link>
      </div>
      {error && <p className="error">{error}</p>}
      <UpcomingMeetingsList
        meetings={meetings}
        chapterId={chapterId}
        canModerate={canModerate}
        onRsvp={handleRsvp}
        onCancelled={refresh}
        instructions={instructions}
      />

      {canModerate && !schedulingOpen && (
        <button className="mute-btn" onClick={() => setSchedulingOpen(true)}>
          + Schedule a meeting
        </button>
      )}

      {canModerate && schedulingOpen && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3>Recurring Meeting</h3>
            <button className="mute-btn" onClick={() => setSchedulingOpen(false)}>
              Hide
            </button>
          </div>
          <form className="inline-form" onSubmit={handleSetRecurrence}>
            <select
              value={recurrenceForm.dayOfWeek}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, dayOfWeek: e.target.value }))}
            >
              {WEEKDAYS.map((day, i) => (
                <option key={day} value={i}>
                  {day}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={recurrenceForm.time}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, time: e.target.value }))}
            />
            <select
              value={recurrenceForm.intervalWeeks}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, intervalWeeks: e.target.value }))}
              disabled={recurrenceForm.alternates}
            >
              <option value="1">Every week</option>
              <option value="2">Every 2 weeks</option>
              <option value="4">Every month</option>
            </select>
            {(recurrenceForm.intervalWeeks !== "1" || recurrenceForm.alternates) && (
              <input
                type="date"
                title="Starting"
                value={recurrenceForm.startDate}
                onChange={(e) => setRecurrenceForm((f) => ({ ...f, startDate: e.target.value }))}
                required
              />
            )}
            <input
              placeholder="Address"
              value={recurrenceForm.address}
              onChange={(e) => setRecurrenceForm((f) => ({ ...f, address: e.target.value }))}
              required
            />
            {flags.meetingInstructions && (
              <input
                placeholder="Meeting instructions (optional)"
                value={recurrenceForm.instructions}
                onChange={(e) => setRecurrenceForm((f) => ({ ...f, instructions: e.target.value }))}
              />
            )}
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={recurrenceForm.alternates}
                onChange={(e) =>
                  setRecurrenceForm((f) => ({
                    ...f,
                    alternates: e.target.checked,
                    intervalWeeks: e.target.checked ? "1" : f.intervalWeeks,
                  }))
                }
              />
              Alternates with another weekday
            </label>
            {recurrenceForm.alternates && (
              <select
                value={recurrenceForm.alternateDayOfWeek}
                onChange={(e) =>
                  setRecurrenceForm((f) => ({ ...f, alternateDayOfWeek: e.target.value }))
                }
              >
                {WEEKDAYS.map((day, i) => (
                  <option key={day} value={i}>
                    {day}
                  </option>
                ))}
              </select>
            )}
            <button className="btn" type="submit">
              Save
            </button>
          </form>

          <h3>One-off Meeting</h3>
          <form className="inline-form" onSubmit={handleCreateManual}>
            <input
              type="date"
              value={manualForm.date}
              onChange={(e) => setManualForm((f) => ({ ...f, date: e.target.value }))}
              required
            />
            <input
              type="time"
              value={manualForm.time}
              onChange={(e) => setManualForm((f) => ({ ...f, time: e.target.value }))}
            />
            <input
              placeholder="Address"
              value={manualForm.address}
              onChange={(e) => setManualForm((f) => ({ ...f, address: e.target.value }))}
              required
            />
            <input
              placeholder="Topic (optional)"
              list="one-off-topic-catalog"
              value={manualForm.topic}
              onChange={(e) => setManualForm((f) => ({ ...f, topic: e.target.value }))}
            />
            <datalist id="one-off-topic-catalog">
              {catalog.map((t) => (
                <option key={t.slug} value={t.name} />
              ))}
            </datalist>
            {flags.meetingInstructions && (
              <input
                placeholder="Meeting instructions (optional)"
                value={manualForm.instructions}
                onChange={(e) => setManualForm((f) => ({ ...f, instructions: e.target.value }))}
              />
            )}
            <button className="btn" type="submit">
              Add
            </button>
          </form>
        </>
      )}
    </div>
  );
}
