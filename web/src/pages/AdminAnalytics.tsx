import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { AnalyticsSummary } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

export function AdminAnalytics() {
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePageLoading(!summary && !error);
  useEffect(() => {
    api
      .getAnalytics()
      .then(setSummary)
      .catch((err: unknown) => setError(String(err)));
  }, []);

  return (
    <div className="page">
      <h2>{t("nav.analytics")}</h2>
      {error && <p className="error">{error}</p>}
      {!summary && !error && <p className="loading">{t("common.loading")}</p>}
      {summary && (
        <>
          <p className="hint">
            {t("analytics.range", { from: summary.fromDate, to: summary.toDate })}
          </p>
          <div className="stats">
            <div className="stat">
              <div className="num">{summary.totalMeetings}</div>
              <div className="label">{t("analytics.meetingsHeld")}</div>
            </div>
            <div className="stat">
              <div className="num">{summary.chaptersActive}</div>
              <div className="label">{t("analytics.groupsActive")}</div>
            </div>
            <div className="stat">
              <div className="num">{summary.totalAttendance}</div>
              <div className="label">{t("analytics.totalAttendance")}</div>
            </div>
            <div className="stat">
              <div className="num">
                {summary.averageAttendance !== null ? summary.averageAttendance.toFixed(1) : "—"}
              </div>
              <div className="label">{t("adminMeetings.avgAttendance")}</div>
            </div>
          </div>

          <h3 style={{ marginTop: 32 }}>{t("analytics.byWeek")}</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t("analytics.week")}</th>
                  <th>{t("nav.meetings")}</th>
                  <th>{t("adminMeetings.attendance")}</th>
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
                    <td colSpan={3}>{t("analytics.none")}</td>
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
