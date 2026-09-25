import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey, type FeatureFlags } from "../lib/types";

const FLAG_LABELS: Record<FeatureFlagKey, { title: string; description: string }> = {
  donations: {
    title: "Donations",
    description:
      "Shows a Donate link on a group's page when its Admin has set a Zeffy campaign URL.",
  },
  topicSuggestions: {
    title: "Topic suggestion + approval workflow",
    description:
      "Lets any Member suggest a discussion topic for an Admin to approve into the shared catalog.",
  },
  meetingInstructions: {
    title: "Meeting instructions",
    description:
      "Lets a Facilitator/Admin add richer per-meeting guidance beyond the group's address hint.",
  },
  banishment: {
    title: "Banishing users",
    description: "Lets a Facilitator/Admin remove a member and block them from rejoining that group.",
  },
  reporting: {
    title: "Reporting users",
    description: "Lets any Member flag another member for Facilitator/Admin attention.",
  },
};

// Admin-only (see NewChapter.tsx's comment). Every backlog feature
// (docs/BACKLOG.md) is built but off by default - this is the one place
// an Admin turns each on/off, network-wide (not per-chapter - see
// flags/repo.ts).
export function AdminFeatureFlags() {
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  const [pending, setPending] = useState<FeatureFlagKey | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      setError(err instanceof Error ? err.message : "Could not update this flag");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="page">
      <h2>Feature Flags</h2>
      <p className="muted" style={{ marginBottom: 20 }}>
        Backlog features, built but off by default. Flipping one on takes effect immediately,
        network-wide.
      </p>
      {error && <p className="error">{error}</p>}
      {!flags && !error && <p className="loading">Loading&hellip;</p>}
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
                  <strong>{title}</strong>
                  <label
                    style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}
                  >
                    <span className="distance">{flags[key] ? "On" : "Off"}</span>
                    <input
                      type="checkbox"
                      checked={flags[key]}
                      disabled={pending === key}
                      onChange={() => toggle(key)}
                    />
                  </label>
                </div>
                <p className="hint" style={{ margin: 0 }}>
                  {description}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
