// Echoes the reference brand mark: the serif Phi logo mark plus a bold
// uppercase stacked wordmark - see docs/PLAN.md for the product context.
// No tagline under it (App Notes: "Philosophy Anywhere" was never the
// real slogan and reads confusingly - "just Practical Philosophy").
export function Wordmark() {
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
