import { useEffect, useState, type CSSProperties } from "react";
import { usePageLoading } from "../lib/pageReady";

// Renders author-written Markdown (a group's description, an inbox
// message). marked + DOMPurify are their own chunk, fetched the first
// time a page needs them - a visitor opening a shared meeting link
// shouldn't download a Markdown parser to read a date. The page gate
// (lib/pageReady.tsx) waits for the first render, same as a fetch.
let renderer: Promise<typeof import("../lib/renderMarkdown")> | undefined;

export function Markdown({
  source,
  className,
  style,
}: {
  source: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    renderer ??= import("../lib/renderMarkdown");
    renderer
      .then((m) => {
        if (!cancelled) setHtml(m.renderMarkdown(source));
      })
      .catch(() => {
        // The chunk didn't load (offline, stale deploy): plain text beats nothing.
        if (!cancelled) setHtml(escapeHtml(source));
      });
    return () => {
      cancelled = true;
    };
  }, [source]);

  usePageLoading(html === null);
  if (html === null) return null;
  return <div className={className} style={style} dangerouslySetInnerHTML={{ __html: html }} />;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>");
}
