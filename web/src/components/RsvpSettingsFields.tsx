import type { RsvpSettings } from "../lib/types";
import { t, tn } from "../i18n";

const CLOSE_OPTIONS = [1, 2, 4, 12, 24, 48];
const LATE_OPTIONS = [2, 6, 12, 24, 48];

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  );
}

// Spots, waitlist, RSVP cutoff and check-in for one meeting (EditMeeting,
// NewMeeting's one-off form) or a whole series (NewMeeting's series form,
// EditChapter's schedule). Everything starts off; rendered inside the
// caller's <form className="form-grid">, state stays with the caller.
export function RsvpSettingsFields({
  value,
  onChange,
}: {
  value: RsvpSettings;
  onChange: (next: RsvpSettings) => void;
}) {
  const set = (patch: Partial<RsvpSettings>) => {
    const next = { ...value, ...patch };
    // Same rules the API applies: a waitlist needs a limit, auto-promote
    // needs a waitlist.
    if (next.capacity === null) next.waitlist = false;
    if (!next.waitlist) next.autoPromote = false;
    onChange(next);
  };
  const capacity = value.capacity ?? 0;

  return (
    <>
      <div className="settings-card">
        <h4>{t("rsvpSettings.spotsTitle")}</h4>
        <div className="setting-row">
          <div>
            <strong>{t("rsvpSettings.limitSpots")}</strong>
            <span>{t("rsvpSettings.limitSpotsHint")}</span>
          </div>
          <Switch
            checked={value.capacity !== null}
            onChange={(on) => set({ capacity: on ? 30 : null })}
            label={t("rsvpSettings.limitSpots")}
          />
        </div>

        {value.capacity !== null && (
          <>
            <div className="form-field">
              {t("rsvpSettings.capacity")}
              <div className="stepper">
                <button
                  type="button"
                  aria-label={t("rsvpSettings.fewer")}
                  onClick={() => set({ capacity: Math.max(1, capacity - 1) })}
                >
                  −
                </button>
                <input
                  aria-label={t("rsvpSettings.capacity")}
                  inputMode="numeric"
                  value={value.capacity}
                  onChange={(e) => {
                    const n = Number(e.target.value.replace(/\D/g, "").slice(0, 3));
                    set({ capacity: Math.max(1, n || 1) });
                  }}
                />
                <button
                  type="button"
                  aria-label={t("rsvpSettings.more")}
                  onClick={() => set({ capacity: Math.min(999, capacity + 1) })}
                >
                  +
                </button>
                <span className="hint">{t("rsvpSettings.facilitatorsDontCount")}</span>
              </div>
            </div>

            <div className="setting-row">
              <div>
                <strong>{t("rsvpSettings.waitlist")}</strong>
                <span>{t("rsvpSettings.waitlistHint")}</span>
              </div>
              <Switch
                checked={value.waitlist}
                onChange={(on) => set({ waitlist: on })}
                label={t("rsvpSettings.waitlist")}
              />
            </div>

            {value.waitlist && (
              <fieldset style={{ border: "none", margin: 0, padding: 0 }}>
                <legend className="form-field" style={{ padding: 0, marginBottom: 8 }}>
                  {t("rsvpSettings.whenSpotOpens")}
                </legend>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <label className="choice-card">
                    <input
                      type="radio"
                      checked={!value.autoPromote}
                      onChange={() => set({ autoPromote: false })}
                    />
                    <span>
                      <strong>{t("rsvpSettings.manual")}</strong>
                      <span>{t("rsvpSettings.manualHint")}</span>
                    </span>
                  </label>
                  <label className="choice-card">
                    <input
                      type="radio"
                      checked={value.autoPromote}
                      onChange={() => set({ autoPromote: true })}
                    />
                    <span>
                      <strong>{t("rsvpSettings.auto")}</strong>
                      <span>{t("rsvpSettings.autoHint")}</span>
                    </span>
                  </label>
                </div>
              </fieldset>
            )}
          </>
        )}

        <label>
          {t("rsvpSettings.closeRsvps")}
          <select
            value={value.closeHoursBefore ?? ""}
            onChange={(e) =>
              set({ closeHoursBefore: e.target.value ? Number(e.target.value) : null })
            }
          >
            <option value="">{t("rsvpSettings.untilStart")}</option>
            {CLOSE_OPTIONS.map((h) => (
              <option key={h} value={h}>
                {tn("rsvpSettings.hoursBefore", h)}
              </option>
            ))}
          </select>
        </label>

        <label>
          {t("rsvpSettings.lateWindow")}
          <select
            value={value.lateCancelHours}
            onChange={(e) => set({ lateCancelHours: Number(e.target.value) })}
          >
            {LATE_OPTIONS.map((h) => (
              <option key={h} value={h}>
                {tn("rsvpSettings.hoursOfStart", h)}
              </option>
            ))}
          </select>
        </label>
        <p className="hint" style={{ margin: "-8px 0 0" }}>
          {t("rsvpSettings.lateWindowHint")}
        </p>
      </div>

      <div className="settings-card">
        <div className="setting-row">
          <div>
            <strong>{t("rsvpSettings.checkIn")}</strong>
            <span>{t("rsvpSettings.checkInHint")}</span>
          </div>
          <Switch
            checked={value.checkIn}
            onChange={(on) => set({ checkIn: on })}
            label={t("rsvpSettings.checkIn")}
          />
        </div>
      </div>
    </>
  );
}
