import { useRef } from "react";
import { t } from "../i18n";

// A plain <textarea> with a small formatting toolbar that writes Markdown
// (rendered by lib/renderMarkdown.ts) - heading, bold, italic,
// strikethrough, divider and link. Used for direct messages
// (NewInboxMessage.tsx, ContactMembers.tsx, InboxThread.tsx's reply).
export function MarkdownEditor({
  value,
  onChange,
  placeholder,
  rows = 8,
  required,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  required?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Wraps the selection (or a placeholder word) in before/after.
  function wrap(before: string, after: string, fallback: string) {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    const selected = value.slice(start, end) || fallback;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }

  // Starts the current line with prefix (or inserts a block on its own line).
  function line(prefix: string, block = false) {
    const el = ref.current;
    if (!el) return;
    const start = el.selectionStart;
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const next = block
      ? value.slice(0, start) +
        `${start > 0 && value[start - 1] !== "\n" ? "\n" : ""}${prefix}\n` +
        value.slice(start)
      : value.slice(0, lineStart) + prefix + value.slice(lineStart);
    onChange(next);
    requestAnimationFrame(() => el.focus());
  }

  const tools: Array<{
    label: string;
    text: string;
    style?: React.CSSProperties;
    run: () => void;
  }> = [
    { label: t("editor.heading"), text: "H", run: () => line("## ") },
    {
      label: t("editor.bold"),
      text: "B",
      style: { fontWeight: 800 },
      run: () => wrap("**", "**", t("editor.bold")),
    },
    {
      label: t("editor.italic"),
      text: "I",
      style: { fontStyle: "italic" },
      run: () => wrap("_", "_", t("editor.italic")),
    },
    {
      label: t("editor.strike"),
      text: "S",
      style: { textDecoration: "line-through" },
      run: () => wrap("~~", "~~", t("editor.strike")),
    },
    { label: t("editor.divider"), text: "—", run: () => line("---", true) },
    { label: t("editor.link"), text: "🔗", run: () => wrap("[", "](https://)", t("editor.link")) },
  ];

  return (
    <div className="md-editor">
      <div className="md-editor-toolbar" role="toolbar" aria-label={t("editor.formatting")}>
        {tools.map((tool) => (
          <button
            key={tool.label}
            type="button"
            title={tool.label}
            aria-label={tool.label}
            style={tool.style}
            onMouseDown={(e) => e.preventDefault()}
            onClick={tool.run}
          >
            {tool.text}
          </button>
        ))}
      </div>
      <textarea
        ref={ref}
        rows={rows}
        value={value}
        placeholder={placeholder}
        required={required}
        maxLength={5000}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
