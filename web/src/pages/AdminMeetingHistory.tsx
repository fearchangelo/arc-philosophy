import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { ChapterSummary, HistoricalMeeting } from "../lib/types";

// Admin-only past-event history: every materialized meeting in a date
// range (default: last 90 days), across all chapters - built on the same
// GSI1 range query analytics/collation already use (api/src/http/
// handler.ts's GET /admin/meetings), so it stays cheap regardless of how
// large the chat/audit-log side of the table grows.
export function AdminMeetingHistory() {
  const [meetings, setMeetings] = useState<HistoricalMeeting[] | null>(null);
  const [chapterNames, setChapterNames] = useState<Map<string, ChapterSummary>>(new Map());
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listChapters().then((chapters) => {
      setChapterNames(new Map(chapters.map((c) => [c.id, c])));
    });
    load();
    // Runs once on mount with the server's default range; the form below
    // re-triggers it with an explicit range on submit.
  }, []);

  function load(fromOverride = from, toOverride = to) {
    setError(null);
    api
      .listMeetingHistory(fromOverride || undefined, toOverride || undefined)
      .then(setMeetings)
      .catch((err: unknown) => setError(String(err)));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    load();
  }

  return (
    <div className="page">
      <h2>Meeting History</h2>
      <form className="inline-form" onSubmit={handleSubmit}>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span style={{ alignSelf: "center" }}>to</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn outline" type="submit">
          Filter
        </button>
      </form>
      <p style={{ color: "var(--muted)", fontSize: 13 }}>
        Defaults to the last 90 days when no range is set.
      </p>

      {error && <p className="error">{error}</p>}
      {!meetings && !error && <p>Loading&hellip;</p>}
      {meetings && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Chapter</th>
                <th>Topic</th>
                <th>Attendance</th>
                <th>Photo</th>
              </tr>
            </thead>
            <tbody>
              {meetings.map((m) => {
                const chapter = chapterNames.get(m.chapterId);
                return (
                  <tr key={`${m.chapterId}-${m.date}`}>
                    <td>{m.date}</td>
                    <td>{chapter ? `${chapter.name}, ${chapter.city}` : m.chapterId}</td>
                    <td>{m.topic ?? "—"}</td>
                    <td>{m.attendanceCount ?? "—"}</td>
                    <td>
                      {m.photoUrl ? (
                        <img src={m.photoUrl} alt="" style={{ width: 40, height: 40, objectFit: "cover" }} />
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
              {meetings.length === 0 && (
                <tr>
                  <td colSpan={5}>No meetings in this range.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
