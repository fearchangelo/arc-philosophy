// Echoes the reference brand mark: the serif Phi logo mark plus a bold
// uppercase stacked wordmark - see docs/PLAN.md for the product context.
// No tagline under it (App Notes: "Philosophy Anywhere" was never the
// real slogan and reads confusingly - "just Practical Philosophy").
export function Wordmark({ compact = false }: { compact?: boolean }) {
  // The top bar's version (TopNav.tsx): a small accent Φ tile and the name
  // on one line, sentence case.
  if (compact) {
    return (
      <div className="wordmark compact">
        <span className="mark-tile" aria-hidden="true">
          Φ
        </span>
        <span className="name">Practical Philosophy</span>
      </div>
    );
  }
  return (
    <div className="wordmark">
      <img className="mark" src="/logo-mark.png" alt="" aria-hidden="true" />
      <h1>
        Practical
        <br />
        Philosophy
      </h1>
    </div>
  );
}
