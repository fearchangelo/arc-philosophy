const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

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
// Schedule" and MeetingsPanel.tsx's "Recurring Meeting" - both used to
// hand-roll the same unlabeled row of inputs, which wrapped into an
// unreadable jumble on a phone. Rendered inside the caller's own
// <form className="form-grid">: every field gets a visible label, short
// ones pair up side by side (.form-pair), and it all stacks to one column
// on narrow screens. State stays with the caller.
export function RecurrenceFields({
  form,
  onChange,
  showInstructions,
}: {
  form: RecurrenceFormState;
  onChange: (patch: Partial<RecurrenceFormState>) => void;
  showInstructions: boolean;
}) {
  const needsStartDate = form.intervalWeeks !== "1" || form.alternates;

  return (
    <>
      <div className="form-pair">
        <label>
          Day
          <select value={form.dayOfWeek} onChange={(e) => onChange({ dayOfWeek: e.target.value })}>
            {WEEKDAYS.map((day, i) => (
              <option key={day} value={i}>
                {day}
              </option>
            ))}
          </select>
        </label>
        <label>
          Time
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
          Repeats
          <select
            value={form.intervalWeeks}
            onChange={(e) => onChange({ intervalWeeks: e.target.value })}
            disabled={form.alternates}
          >
            <option value="1">Every week</option>
            <option value="2">Every 2 weeks</option>
            <option value="4">Every month</option>
          </select>
        </label>
        {needsStartDate && (
          <label>
            Starting on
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
        Alternates with another weekday every other week
      </label>
      {form.alternates && (
        <label>
          Alternate day
          <select
            value={form.alternateDayOfWeek}
            onChange={(e) => onChange({ alternateDayOfWeek: e.target.value })}
          >
            {WEEKDAYS.map((day, i) => (
              <option key={day} value={i}>
                {day}
              </option>
            ))}
          </select>
        </label>
      )}

      <label>
        Address
        <input
          placeholder="123 Main St, Springfield"
          value={form.address}
          onChange={(e) => onChange({ address: e.target.value })}
          required
        />
      </label>
      {showInstructions && (
        <label>
          Meeting instructions (optional)
          <input
            placeholder="e.g. Ring unit 4B, enter through the back door"
            value={form.instructions}
            onChange={(e) => onChange({ instructions: e.target.value })}
          />
        </label>
      )}
    </>
  );
}
