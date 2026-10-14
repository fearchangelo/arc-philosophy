import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey, type FeatureFlags } from "../lib/types";
import type { MessageKey } from "../i18n/locales/en";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// Translation keys, resolved at render time.
const FLAG_LABELS: Record<FeatureFlagKey, { title: MessageKey; description: MessageKey }> = {
  donations: { title: "flags.donations", description: "flags.donationsDesc" },
  topicSuggestions: { title: "flags.topicSuggestions", description: "flags.topicSuggestionsDesc" },
  meetingInstructions: {
    title: "flags.meetingInstructions",
    description: "flags.meetingInstructionsDesc",
  },
  banishment: { title: "flags.banishment", description: "flags.banishmentDesc" },
  reporting: { title: "flags.reporting", description: "flags.reportingDesc" },
};

// Admin-only (see NewChapter.tsx's comment). Every backlog feature
// (docs/BACKLOG.md) is built but off by default - this is the one place
// an Admin turns each on/off, network-wide (not per-chapter - see
// flags/repo.ts).
export function AdminFeatureFlags() {
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  const [pending, setPending] = useState<FeatureFlagKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePageLoading(!flags && !error);
  useEffect(() => {
    api
      .getFeatureFlags()
      .then(setFlags)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  async function toggle(key: FeatureFlagKey) {
    if (!flags) return;
    setPending(key);
    setError(null);
    try {
      setFlags(await api.setFeatureFlag(key, !flags[key]));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("flags.couldNotUpdate"));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="page">
      <h2>{t("nav.featureFlags")}</h2>
      <p className="muted" style={{ marginBottom: 20 }}>
        {t("flags.intro")}
      </p>
      {error && <p className="error">{error}</p>}
      {!flags && !error && <p className="loading">{t("common.loading")}</p>}
      {flags && (
        <ul className="chapter-list">
          {FEATURE_FLAG_KEYS.map((key) => {
            const { title, description } = FLAG_LABELS[key];
            return (
              <li key={key} style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    width: "100%",
                    gap: 12,
                  }}
                >
                  <strong>{t(title)}</strong>
                  <label
                    style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}
                  >
                    <span className="distance">{flags[key] ? t("flags.on") : t("flags.off")}</span>
                    <input
                      type="checkbox"
                      checked={flags[key]}
                      disabled={pending === key}
                      onChange={() => toggle(key)}
                    />
                  </label>
                </div>
                <p className="hint" style={{ margin: 0 }}>
                  {t(description)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
