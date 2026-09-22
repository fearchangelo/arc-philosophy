import { marked } from "marked";
import DOMPurify from "dompurify";

// breaks: true so a single newline (what a Leader/Admin actually types in a
// plain <textarea>, not a blank-line-separated Markdown paragraph) renders
// as a line break - otherwise soft-wrapped description text would collapse
// back into one run-on line, which is the exact thing this replaced (see
// ChapterChat.tsx's chapter-description).
marked.setOptions({ breaks: true, gfm: true });

// Chapter.description is free text from any Admin/Leader, rendered on a
// page every visitor (including a signed-in non-member previewing the
// chapter) loads - sanitize the compiled HTML before it ever reaches
// dangerouslySetInnerHTML, the same as any other untrusted-author-input
// case, not just because we currently trust Leaders/Admins.
export function renderMarkdown(source: string): string {
  return DOMPurify.sanitize(marked.parse(source) as string);
}
