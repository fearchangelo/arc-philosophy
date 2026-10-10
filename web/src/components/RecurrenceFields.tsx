import { weekdayName } from "../lib/formatMeeting";
import { LocationPicker } from "./LocationPicker";
import { t } from "../i18n";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

export interface RecurrenceFormState {
  dayOfWeek: string;
  time: string;
  address: string;
  intervalWeeks: string;
  startDate: string;
  alternates: boolean;
  alternateDayOfWeek: string;
  instructions: string;
}

// The recurring-schedule fields, shared by EditChapter.tsx's "Meeting
// Schedule" and NewMeeting.tsx's "Scheduled Meeting Series" - both used to
// hand-roll the same unlabeled row of inputs, which wrapped into an
// unreadable jumble on a phone. Rendered inside the caller's own
// <form className="form-grid">: every field gets a visible label, short
// ones pair up side by side (.form-pair), and it all stacks to one column
// on narrow screens. State stays with the caller.
export function RecurrenceFields({
  chapterId,
  form,
  onChange,
  showInstructions,
}: {
  /** For the saved-locations picker. */
  chapterId: string;
  form: RecurrenceFormState;
  onChange: (patch: Partial<RecurrenceFormState>) => void;
  showInstructions: boolean;
}) {
  const needsStartDate = form.intervalWeeks !== "1" || form.alternates;

  return (
    <>
      <div className="form-pair">
        <label>
          {t("recurrence.day")}
          <select value={form.dayOfWeek} onChange={(e) => onChange({ dayOfWeek: e.target.value })}>
            {WEEKDAYS.map((i) => (
              <option key={i} value={i}>
                {weekdayName(i)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("form.time")}
          <input
            type="time"
            value={form.time}
            onChange={(e) => onChange({ time: e.target.value })}
            required
          />
        </label>
      </div>

      <div className="form-pair">
        <label>
          {t("recurrence.repeats")}
          <select
            value={form.intervalWeeks}
            onChange={(e) => onChange({ intervalWeeks: e.target.value })}
            disabled={form.alternates}
          >
            <option value="1">{t("recurrence.everyWeek")}</option>
            <option value="2">{t("recurrence.every2Weeks")}</option>
            <option value="4">{t("recurrence.everyMonth")}</option>
          </select>
        </label>
        {needsStartDate && (
          <label>
            {t("recurrence.startingOn")}
            <input
              type="date"
              value={form.startDate}
              onChange={(e) => onChange({ startDate: e.target.value })}
              required
            />
          </label>
        )}
      </div>

      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={form.alternates}
          onChange={(e) =>
            onChange({
              alternates: e.target.checked,
              // Alternating already implies weekly - see RecurrenceRule.
              intervalWeeks: e.target.checked ? "1" : form.intervalWeeks,
            })
          }
        />
        {t("recurrence.alternates")}
      </label>
      {form.alternates && (
        <label>
          {t("recurrence.alternateDay")}
          <select
            value={form.alternateDayOfWeek}
            onChange={(e) => onChange({ alternateDayOfWeek: e.target.value })}
          >
            {WEEKDAYS.map((i) => (
              <option key={i} value={i}>
                {weekdayName(i)}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="form-field">
        {t("form.address")}
        <LocationPicker
          chapterId={chapterId}
          value={form.address}
          onChange={(address) => onChange({ address })}
          required
        />
      </div>
      {showInstructions && (
        <label>
          {t("form.instructionsOptional")}
          <input
            placeholder={t("form.instructionsPlaceholder")}
            value={form.instructions}
            onChange={(e) => onChange({ instructions: e.target.value })}
          />
        </label>
      )}
    </>
  );
}
