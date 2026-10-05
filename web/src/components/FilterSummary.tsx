import { t } from "../i18n";
// Shared by every filtered list screen (ChapterDirectory, AdminUsers,
// AdminMeetings, AdminAuditLog, Profile's Meeting History) so the "how many
// am I looking at, and how do I get back to everything" pattern stays
// identical across the app rather than reinvented per page.
export function FilterSummary({
  shown,
  total,
  active,
  onClear,
  noun = t("filter.results"),
}: {
  shown: number;
  total: number;
  /** Whether any filter is currently narrowing the list. */
  active: boolean;
  onClear: () => void;
  noun?: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        margin: "-6px 0 14px",
      }}
    >
      <span className="muted">
        {active ? t("filter.showing", { shown, total, noun }) : t("filter.total", { total, noun })}
      </span>
      {active && (
        <button type="button" className="link-btn" onClick={onClear}>
          {t("filter.clear")}
        </button>
      )}
    </div>
  );
}
