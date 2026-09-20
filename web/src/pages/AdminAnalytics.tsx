import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { AnalyticsSummary } from "../lib/types";

export function AdminAnalytics() {
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getAnalytics().then(setSummary).catch((err: unknown) => setError(String(err)));
  }, []);

  return (
    <div className="page">
      <h2>Analytics</h2>
      {error && <p className="error">{error}</p>}
      {!summary && !error && <p className="loading">Loading&hellip;</p>}
      {summary && (
        <>
          <p style={{ color: "var(--muted)", fontSize: 13 }}>
            {summary.fromDate} to {summary.toDate}
          </p>
          <div className="stats">
            <div className="stat">
              <div className="num">{summary.totalMeetings}</div>
              <div className="label">meetings held</div>
            </div>
            <div className="stat">
              <div className="num">{summary.chaptersActive}</div>
              <div className="label">chapters active</div>
            </div>
            <div className="stat">
              <div className="num">{summary.totalAttendance}</div>
              <div className="label">total attendance reported</div>
            </div>
            <div className="stat">
              <div className="num">
                {summary.averageAttendance !== null ? summary.averageAttendance.toFixed(1) : "—"}
              </div>
              <div className="label">avg. attendance / meeting</div>
            </div>
          </div>

          <h3 style={{ marginTop: 32 }}>By Week</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Week</th>
                  <th>Meetings</th>
                  <th>Attendance</th>
                </tr>
              </thead>
              <tbody>
                {summary.byWeek.map((w) => (
                  <tr key={w.weekId}>
                    <td>{w.weekId}</td>
                    <td>{w.meetings}</td>
                    <td>{w.attendance}</td>
                  </tr>
                ))}
                {summary.byWeek.length === 0 && (
                  <tr>
                    <td colSpan={3}>No meetings in this window yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
