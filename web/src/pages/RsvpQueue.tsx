import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import { formatStamp, leadText, recordPill } from "../lib/rsvpHistory";
import { HistoryLegend, HistoryStrip, RecordPill } from "../components/HistoryStrip";
import { MemberHistoryModal } from "../components/MemberHistoryModal";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { Chapter, MeetingWithReviews, MemberHistory, RsvpQueue as Queue } from "../lib/types";
import { t } from "../i18n";
import { BackLink } from "../components/BackLink";
import { usePageLoading } from "../lib/pageReady";

type Sort = "risk" | "time" | "name";
type Person = { userId: string; userName: string };

// How likely someone is to drop out, for "least reliable first".
function risk(h: MemberHistory): number {
  return h.summary.noShows * 2 + h.summary.lateCancels;
}

// A meeting's RSVPs for its Facilitators/Admins (MeetingDetail.tsx's
// "RSVPs" tile): going, waitlist and cancelled - each person with their
// last 8 meetings and record, so a serial late-canceller stands out
// without anyone having to remember the pattern. Names open the member's
// full timeline. Until the meeting starts, a Facilitator can also take
// someone off the list or move them to the waitlist, to open the spot for
// someone who'll come - the member is told, and can RSVP again. The API
// refuses everyone else (requireLeaderOrAdmin).
export function RsvpQueue() {
  const { chapterId, date } = useParams<{ chapterId: string; date: string }>();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [meeting, setMeeting] = useState<MeetingWithReviews | null>(null);
  // Ticked rows, for "Message selected" (ContactMembers' custom list).
  const [picked, setPicked] = useState<string[]>([]);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [sort, setSort] = useState<Sort>("time");
  const [openMember, setOpenMember] = useState<string | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Who a Remove / Move to waitlist confirmation is open for.
  const [removing, setRemoving] = useState<Person | null>(null);
  const [removeUpcoming, setRemoveUpcoming] = useState(false);
  const [moving, setMoving] = useState<Person | null>(null);
  const [changing, setChanging] = useState(false);

  const load = useCallback(() => {
    if (!chapterId || !date) return;
    api
      .getRsvpQueue(chapterId, date)
      .then(setQueue)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    api
      .getMeeting(chapterId, date)
      .then(setMeeting)
      .catch(() => {});
  }, [chapterId, date]);

  usePageLoading(!queue && !error);
  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch(() => {});
    load();
  }, [chapterId, load]);

  const going = useMemo(() => {
    if (!queue) return [];
    const list = [...queue.going];
    if (sort === "risk") list.sort((a, b) => risk(b.history) - risk(a.history));
    if (sort === "name") list.sort((a, b) => a.userName.localeCompare(b.userName));
    return list;
  }, [queue, sort]);

  async function handlePromote(userId: string) {
    if (!chapterId || !date) return;
    setPromoting(userId);
    setError(null);
    try {
      await api.promoteFromWaitlist(chapterId, date, userId);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPromoting(null);
    }
  }

  // Remove (optionally from the group's other upcoming meetings too) or
  // Move to waitlist, once confirmed.
  async function handleChange(change: () => Promise<unknown>) {
    setChanging(true);
    setError(null);
    try {
      await change();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChanging(false);
      setRemoving(null);
      setMoving(null);
    }
  }

  // The lists are the record once the meeting has started.
  const canManage = Boolean(queue && !queue.started);
  const busy = promoting !== null || changing;
  // A row's actions sit one above the other, so the column is only as
  // wide as its longest label and the table still fits the page.
  const actionStack: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 8,
  };
  const removeButton = (person: Person) => (
    <button
      type="button"
      className="text-btn"
      style={{ color: "var(--danger)", textAlign: "right" }}
      disabled={busy}
      onClick={() => {
        setRemoveUpcoming(false);
        setRemoving(person);
      }}
    >
      {t("rsvpQueue.remove")}
    </button>
  );

  const tz = chapter?.timezone;
  const capacity = queue?.settings.capacity ?? null;
  const lateCount = queue?.cancelled.filter((c) => c.late).length ?? 0;

  const nameCell = (userId: string, userName: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <input
        type="checkbox"
        aria-label={t("rsvpQueue.selectMember", { name: userName })}
        checked={picked.includes(userId)}
        onChange={() =>
          setPicked((prev) =>
            prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
          )
        }
      />
      <button type="button" className="name-btn" onClick={() => setOpenMember(userId)}>
        {userName}
      </button>
    </span>
  );

  return (
    <div className="page">
      <BackLink
        to={`/chapters/${chapterId}/meetings/${date}`}
        style={{ display: "inline-block" }}
      />
      <div className="page-header" style={{ marginTop: 8 }}>
        <div>
          <h2>{t("rsvpQueue.title")}</h2>
          {chapter && date && (
            <p className="hint" style={{ margin: "4px 0 0" }}>
              {chapter.name} · {formatMeetingDate(date)}
              {meeting ? ` · ${formatTime12h(meeting.time)}` : ""}
            </p>
          )}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link className="btn outline" to={`/chapters/${chapterId}/rsvp-report`}>
            {t("rsvpQueue.reliabilityReport")}
          </Link>
          {picked.length > 0 && (
            <Link
              className="btn"
              to={`/chapters/${chapterId}/contact?to=${picked.map(encodeURIComponent).join(",")}`}
            >
              {t("rsvpQueue.messageSelected", { count: picked.length })}
            </Link>
          )}
          {queue?.settings.checkIn && (
            <Link className="btn" to={`/chapters/${chapterId}/meetings/${date}/check-in`}>
              {t("rsvpQueue.openCheckIn")}
            </Link>
          )}
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {!queue && !error && <p className="loading">{t("common.loading")}</p>}

      {queue && (
        <>
          <div className="stats">
            <div className="stat">
              <div className="num">
                {queue.going.length}
                {capacity !== null && (
                  <span style={{ fontSize: 16, color: "var(--muted)" }}> / {capacity}</span>
                )}
              </div>
              <div className="label">
                {capacity !== null && queue.going.length >= capacity
                  ? t("rsvpQueue.goingFull")
                  : t("rsvpQueue.going")}
              </div>
            </div>
            {queue.settings.waitlist && (
              <div className="stat">
                <div className="num">{queue.waitlist.length}</div>
                <div className="label">{t("rsvpQueue.waitlist")}</div>
              </div>
            )}
            <div className="stat">
              <div className="num">{queue.cancelled.length}</div>
              <div className="label">{t("rsvpQueue.cancelledLate", { late: lateCount })}</div>
            </div>
          </div>
          <p className="hint" style={{ marginTop: -12 }}>
            {t("rsvpQueue.facilitatorsNote")}
          </p>

          <HistoryLegend />

          {(queue.settings.waitlist || queue.waitlist.length > 0) && (
            <div className="admin-panel">
              <h3>
                {t("rsvpQueue.waitlist")} · {queue.waitlist.length}
              </h3>
              <p className="hint" style={{ marginTop: -6 }}>
                {queue.settings.autoPromote ? t("rsvpQueue.autoHint") : t("rsvpQueue.manualHint")}
              </p>
              {queue.waitlist.length === 0 ? (
                <p className="muted">{t("rsvpQueue.noWaitlist")}</p>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>{t("rsvpQueue.member")}</th>
                        <th>{t("rsvpQueue.joinedWaitlist")}</th>
                        <th>{t("rsvpQueue.lastMeetings", { count: queue.historyDates.length })}</th>
                        <th>{t("rsvpQueue.record")}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {queue.waitlist.map((w) => (
                        <tr key={w.userId}>
                          <td className="muted">{w.position}</td>
                          <td>{nameCell(w.userId, w.userName)}</td>
                          <td className="muted">{formatStamp(w.joinedAt, tz)}</td>
                          <td>
                            <HistoryStrip
                              outcomes={w.history.outcomes}
                              dates={queue.historyDates}
                            />
                          </td>
                          <td>
                            <RecordPill summary={w.history.summary} />
                          </td>
                          <td>
                            <div style={actionStack}>
                              <button
                                type="button"
                                className="btn outline"
                                style={{ padding: "6px 14px", fontSize: 13, whiteSpace: "nowrap" }}
                                disabled={busy}
                                onClick={() => handlePromote(w.userId)}
                              >
                                {promoting === w.userId
                                  ? t("common.saving")
                                  : t("rsvpQueue.giveSpot")}
                              </button>
                              {canManage && removeButton(w)}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="admin-panel">
            <div className="page-header" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>
                {t("rsvpQueue.going")} · {queue.going.length}
              </h3>
              <label className="inline-check">
                {t("rsvpQueue.sortBy")}
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="time">{t("rsvpQueue.sortTime")}</option>
                  <option value="risk">{t("rsvpQueue.sortRisk")}</option>
                  <option value="name">{t("rsvpQueue.sortName")}</option>
                </select>
              </label>
            </div>
            {going.length === 0 ? (
              <p className="muted">{t("meeting.noRsvps")}</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("rsvpQueue.member")}</th>
                      <th>{t("rsvpQueue.firstRsvpd")}</th>
                      <th>{t("rsvpQueue.lastMeetings", { count: queue.historyDates.length })}</th>
                      <th>{t("rsvpQueue.record")}</th>
                      {canManage && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {going.map((g) => (
                      <tr key={g.userId}>
                        <td>{nameCell(g.userId, g.userName)}</td>
                        <td className="muted">{formatStamp(g.rsvpAt, tz)}</td>
                        <td>
                          <HistoryStrip outcomes={g.history.outcomes} dates={queue.historyDates} />
                        </td>
                        <td>
                          <RecordPill summary={g.history.summary} />
                        </td>
                        {canManage && (
                          <td>
                            <div style={actionStack}>
                              {queue.settings.waitlist && (
                                <button
                                  type="button"
                                  className="text-btn"
                                  style={{ textAlign: "right" }}
                                  disabled={busy}
                                  onClick={() => setMoving(g)}
                                >
                                  {t("rsvpQueue.moveToWaitlist")}
                                </button>
                              )}
                              {removeButton(g)}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="admin-panel">
            <h3>
              {t("rsvpQueue.cancelled")} · {queue.cancelled.length}
            </h3>
            {queue.cancelled.length === 0 ? (
              <p className="muted">{t("rsvpQueue.noCancelled")}</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("rsvpQueue.member")}</th>
                      <th>{t("rsvpQueue.rsvpd")}</th>
                      <th>{t("rsvpQueue.cancelledAt")}</th>
                      <th>{t("rsvpQueue.beforeStart")}</th>
                      <th>{t("rsvpQueue.record")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.cancelled.map((c) => (
                      <tr key={c.userId}>
                        <td>{nameCell(c.userId, c.userName)}</td>
                        <td className="muted">
                          {c.firstRsvpAt ? formatStamp(c.firstRsvpAt, tz) : "—"}
                        </td>
                        <td className="muted">{formatStamp(c.cancelledAt, tz)}</td>
                        <td>
                          <span className={`record-pill ${c.late ? "warn" : "new"}`}>
                            {leadText(c.hoursBefore)}
                            {c.late ? ` · ${t("rsvpQueue.late")}` : ""}
                          </span>
                        </td>
                        <td>
                          <span className={`record-pill ${recordPill(c.history.summary).tone}`}>
                            {recordPill(c.history.summary).text}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <ConfirmDialog
        open={removing !== null}
        message={t("rsvpQueue.confirmRemove", { name: removing?.userName ?? "" })}
        confirmLabel={changing ? t("common.saving") : t("rsvpQueue.remove")}
        danger
        busy={changing}
        onConfirm={() =>
          removing &&
          chapterId &&
          date &&
          void handleChange(() => api.removeRsvp(chapterId, date, removing.userId, removeUpcoming))
        }
        onCancel={() => setRemoving(null)}
      >
        <label className="inline-check" style={{ marginBottom: 18 }}>
          <input
            type="checkbox"
            checked={removeUpcoming}
            disabled={changing}
            onChange={(e) => setRemoveUpcoming(e.target.checked)}
          />
          {t("rsvpQueue.removeUpcoming")}
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={moving !== null}
        message={t("rsvpQueue.confirmMove", { name: moving?.userName ?? "" })}
        confirmLabel={changing ? t("common.saving") : t("rsvpQueue.moveToWaitlist")}
        busy={changing}
        onConfirm={() =>
          moving &&
          chapterId &&
          date &&
          void handleChange(() => api.moveRsvpToWaitlist(chapterId, date, moving.userId))
        }
        onCancel={() => setMoving(null)}
      />

      {openMember && chapterId && (
        <MemberHistoryModal
          chapterId={chapterId}
          userId={openMember}
          timeZone={tz}
          onClose={() => setOpenMember(null)}
        />
      )}
    </div>
  );
}
