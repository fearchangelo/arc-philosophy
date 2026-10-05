import { useId, useRef, useState } from "react";
import type { TopicCatalogEntry } from "../lib/types";
import { t } from "../i18n";

// A real combo box for picking a meeting's topic: type to filter the topic
// catalog, or open the full list with the chevron, and still free to type
// a topic that isn't in it. Replaces <input list> + <datalist>, which on
// iPhone Safari looks and behaves like a plain text field (no visible
// dropdown). Used by EditMeeting.tsx and MeetingsPanel.tsx's one-off form;
// renders inside a .form-grid <label>, so it brings no label of its own.
export function TopicCombobox({
  value,
  onChange,
  topics,
  placeholder,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  topics: TopicCatalogEntry[];
  placeholder?: string;
  id?: string;
}) {
  const autoId = useId();
  const inputId = id ?? `topic-combobox-${autoId}`;
  const listId = `${inputId}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // Typing filters; opening with the chevron (or an exact match) shows all.
  const [filtering, setFiltering] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const needle = value.trim().toLowerCase();
  const options =
    filtering && needle
      ? topics.filter((topic) => topic.name.toLowerCase().includes(needle))
      : topics;

  function choose(name: string) {
    onChange(name);
    setOpen(false);
    setActive(-1);
    setFiltering(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && active >= 0 && options[active]) {
      e.preventDefault();
      choose(options[active].name);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="combobox">
      <div className="combobox-field">
        <input
          ref={inputRef}
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setFiltering(true);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          // Deferred so a tap on an option lands before the list closes.
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          className="combobox-toggle"
          aria-label={open ? t("topic.hideTopics") : t("topic.showAllTopics")}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setFiltering(false);
            setOpen((o) => !o);
            inputRef.current?.focus();
          }}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      {open && (
        <ul className="combobox-list" id={listId} role="listbox">
          {options.map((topic, i) => (
            <li
              key={topic.slug}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(topic.name)}
            >
              {topic.name}
            </li>
          ))}
          {options.length === 0 && (
            <li className="combobox-empty" role="presentation">
              {value.trim()
                ? t("topic.useAsNew", { topic: value.trim() })
                : t("topic.noneInCatalog")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
