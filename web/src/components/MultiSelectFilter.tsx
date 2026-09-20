import { useEffect, useRef, useState } from "react";

// A checkbox dropdown, not a native <select multiple> - that control's
// UX (ctrl/cmd-click to select more than one) is unfamiliar enough that
// almost nobody outside a power-user audience discovers it on their own.
// Used by AdminUsers.tsx for its Country/Chapter/Role filters, each of
// which needs "any of several" rather than "exactly one".
export function MultiSelectFilter({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: Array<{ value: string; label: string }>;
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function toggle(value: string) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange(next);
  }

  return (
    <div className="multiselect" ref={ref}>
      <button type="button" className="multiselect-btn" onClick={() => setOpen((v) => !v)}>
        {label}
        {selected.size > 0 ? ` (${selected.size})` : ""}
      </button>
      {open && (
        <div className="multiselect-dropdown">
          {options.length === 0 && <p className="muted" style={{ padding: "8px 12px" }}>No options.</p>}
          {options.map((o) => (
            <label key={o.value} className="multiselect-option">
              <input type="checkbox" checked={selected.has(o.value)} onChange={() => toggle(o.value)} />
              {o.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
