import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { isoWeekId } from "../lib/week";
import type { Collation } from "../lib/types";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// Runs automatically every Monday (infra/lib/constructs/collation-job.ts),
// but an Admin can also regenerate the current week on demand here
// (SPEC.md's Weekly Topic/Meetings: "the admin can generate a weekly
// collation of pictures from all meetings that took place that week").
export function AdminCollation() {
  const [weekId, setWeekId] = useState(isoWeekId());
  const [collation, setCollation] = useState<Collation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  function load(week: string) {
    setError(null);
    api
      .getCollation(week)
      .then(setCollation)
      .catch(() => {
        setCollation(null);
        setError(t("collation.noneForWeek"));
      });
  }

  usePageLoading(!collation && !error);
  useEffect(() => {
    load(weekId);
    // Runs once on mount only - `weekId` changes are applied via the Load
    // button instead, not automatically on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const result = await api.generateCollation();
      setWeekId(result.weekId);
      setCollation(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("collation.couldNotGenerate"));
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="page">
      <h2>{t("collation.title")}</h2>
      <div className="inline-form">
        <input
          value={weekId}
          onChange={(e) => setWeekId(e.target.value)}
          placeholder="2026-W08"
          style={{ maxWidth: 140 }}
        />
        <button className="btn outline" onClick={() => load(weekId)}>
          {t("collation.load")}
        </button>
        <button className="btn" onClick={handleGenerate} disabled={generating}>
          {generating ? t("collation.generating") : t("collation.generate")}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {collation && (
        <>
          <p className="hint">
            {t("collation.summary", {
              count: collation.photos.length,
              date: new Date(collation.generatedAt).toLocaleString(locale()),
            })}
          </p>
          <div className="photo-grid">
            {collation.photos.map((p, i) => (
              <figure key={`${p.chapterId}-${i}`}>
                <img src={p.photoUrl} alt={t("collation.photoAlt", { id: p.chapterId })} />
                <figcaption>
                  {p.chapterId} &middot; {p.date}
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
